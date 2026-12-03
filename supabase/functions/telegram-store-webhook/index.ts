import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}
function safeEqual(a: string, b: string) {
  if (!a || a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function serviceKey(): string | null {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : null;
  } catch { return null; }
}
async function botApi<T>(method: string, body: Record<string, unknown>): Promise<T> {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token) throw new Error("Telegram bot is not configured");
  const response = await fetch(`https://api.telegram.org/bot${token}/${method}`, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result?.ok) throw new Error(`Telegram ${method} failed: ${result?.description || response.status}`);
  return result.result as T;
}
const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const expectedSecret = Deno.env.get("TELEGRAM_WEBHOOK_SECRET");
  const suppliedSecret = req.headers.get("x-telegram-bot-api-secret-token") || "";
  if (!expectedSecret) return json({ error: "Webhook secret is not configured" }, 503);
  if (!safeEqual(suppliedSecret, expectedSecret)) return json({ error: "Unauthorized" }, 401);

  const url = Deno.env.get("SUPABASE_URL");
  const key = serviceKey();
  if (!url || !key) return json({ error: "Database connection is not configured" }, 503);
  const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  try {
    const update = await req.json();
    const updateId = Number(update?.update_id);
    if (!Number.isSafeInteger(updateId) || updateId < 0) return json({ ok: true, ignored: true });

    if (update?.pre_checkout_query) {
      const q = update.pre_checkout_query;
      const playerId = String(q.from?.id || "");
      const payload = typeof q.invoice_payload === "string" ? q.invoice_payload : "";
      let accepted = false;
      if (/^[1-9]\d*$/.test(playerId) && uuidPattern.test(payload) && q.currency === "XTR" && Number.isInteger(q.total_amount)) {
        const { data, error } = await db.rpc("store_accept_precheckout", {
          p_query_id: String(q.id), p_player_telegram_id: playerId, p_quote_id: payload,
          p_invoice_payload: payload, p_currency: q.currency, p_total_amount: q.total_amount,
        });
        accepted = !error && data?.ok === true;
        if (error) console.error("Pre-checkout validation failed:", error.message);
      }
      await botApi<boolean>("answerPreCheckoutQuery", {
        pre_checkout_query_id: String(q.id), ok: accepted,
        ...(!accepted ? { error_message: "Счёт устарел или уже использован. Откройте магазин и попробуйте снова." } : {}),
      });
      return json({ ok: true, pre_checkout_accepted: accepted });
    }

    const message = update?.message;
    const payment = message?.successful_payment;
    if (payment) {
      const playerId = String(message.from?.id || "");
      const payload = typeof payment.invoice_payload === "string" ? payment.invoice_payload : "";
      if (!/^[1-9]\d*$/.test(playerId) || !uuidPattern.test(payload)) return json({ error: "Invalid successful payment update" }, 400);
      const chargeId = String(payment.telegram_payment_charge_id || "");
      const { data, error } = await db.rpc("store_confirm_successful_payment", {
        p_update_id: updateId, p_player_telegram_id: playerId, p_quote_id: payload,
        p_invoice_payload: payload, p_currency: String(payment.currency || ""),
        p_total_amount: Number(payment.total_amount), p_telegram_payment_charge_id: chargeId,
        p_provider_payment_charge_id: payment.provider_payment_charge_id || null,
      });
      if (error) throw error;

      // A repeated invoice can produce an extra, distinct charge. Refund that charge;
      // a repeated update/charge is idempotent and must not be refunded twice.
      const { data: exception } = await db.from("store_payment_exceptions")
        .select("status").eq("telegram_payment_charge_id", chargeId).maybeSingle();
      if (data?.refund_required || exception?.status === "refund_required" || exception?.status === "refund_failed") {
        let refunded = false;
        let failure: string | null = null;
        try {
          await botApi<boolean>("refundStarPayment", { user_id: Number(playerId), telegram_payment_charge_id: chargeId });
          refunded = true;
        } catch (e) {
          failure = e instanceof Error ? e.message : "Stars refund failed";
        }
        const { error: markError } = await db.rpc("store_mark_payment_exception_refund", {
          p_telegram_payment_charge_id: chargeId, p_refund_succeeded: refunded, p_error_detail: failure,
        });
        if (markError) throw markError;
        if (!refunded) console.error("Extra payment refund remains pending:", failure);
      }
      return json({ ok: true, payment_processed: Boolean(data?.ok), refund_required: Boolean(data?.refund_required) });
    }

    const refundedPayment = message?.refunded_payment;
    if (refundedPayment) {
      const chargeId = String(refundedPayment.telegram_payment_charge_id || "");
      if (!chargeId) return json({ error: "Missing refund charge id" }, 400);
      const { data, error } = await db.rpc("store_record_refund", {
        p_update_id: updateId, p_telegram_payment_charge_id: chargeId,
        p_reason: "Telegram refunded_payment update",
      });
      if (error) throw error;
      return json({ ok: true, refund_recorded: Boolean(data?.ok) });
    }

    return json({ ok: true, ignored: true });
  } catch (error) {
    console.error("Telegram store webhook failed:", error instanceof Error ? error.message : error);
    return json({ error: "Webhook processing failed" }, 500);
  }
});
