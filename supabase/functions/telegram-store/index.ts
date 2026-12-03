import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
function reply(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
}
function toHex(bytes: ArrayBuffer) {
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(keyBytes: Uint8Array, message: string) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}
function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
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
async function telegramUserId(initData: string): Promise<string> {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!token || !initData || initData.length > 10_000) throw new Error("Telegram authentication unavailable");
  const params = new URLSearchParams(initData);
  const received = params.get("hash") || "";
  if (!/^[a-f0-9]{64}$/i.test(received)) throw new Error("Invalid Telegram signature");
  const dataCheck = [...params.entries()].filter(([k]) => k !== "hash")
    .sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join("\n");
  const secret = await hmac(new TextEncoder().encode("WebAppData"), token);
  const calculated = toHex(await hmac(secret, dataCheck));
  if (!equal(calculated, received.toLowerCase())) throw new Error("Telegram signature verification failed");
  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(authDate) || authDate > now + 60 || now - authDate > 86_400) throw new Error("Telegram session expired");
  const rawUser = params.get("user");
  if (!rawUser) throw new Error("Telegram user is missing");
  const user = JSON.parse(rawUser);
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) throw new Error("Invalid Telegram user");
  return String(user.id);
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

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const playerId = await telegramUserId(typeof body?.initData === "string" ? body.initData : "");
    const productNumber = Number(body?.productNumber);
    if (!Number.isInteger(productNumber) || productNumber < 1 || productNumber > 9) return reply({ error: "Invalid gold digit" }, 400);

    const url = Deno.env.get("SUPABASE_URL");
    const key = serviceKey();
    if (!url || !key) return reply({ error: "Database connection is not configured" }, 503);
    const db = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

    const { data: settings, error: settingsError } = await db.from("store_financial_settings")
      .select("sales_enabled,reward_rate_usd_per_star,crypto_payouts_enabled")
      .eq("id", true).maybeSingle();
    if (settingsError || !settings) throw new Error("Store configuration unavailable");
    if (!settings.sales_enabled) return reply({ error: "STORE_SALES_DISABLED", message: "Продажи пока закрыты: магазин проходит тестирование." }, 423);
    if (settings.reward_rate_usd_per_star === null) return reply({ error: "REWARD_RATE_NOT_CONFIGURED" }, 503);

    const { data: quote, error: quoteError } = await db.rpc("store_create_quote", {
      p_player_telegram_id: playerId, p_product_number: productNumber,
    });
    if (quoteError) throw quoteError;
    if (!quote?.quote_id || !Number.isInteger(Number(quote.stars_amount))) throw new Error("Invalid server quote");

    const invoicePayload = String(quote.quote_id);
    const title = `Золотая цифра ${productNumber}`;
    const description = "Постоянная золотая цифра для всех режимов Sudoku";
    const invoiceUrl = await botApi<string>("createInvoiceLink", {
      title, description, payload: invoicePayload, provider_token: "", currency: "XTR",
      prices: [{ label: title, amount: Number(quote.stars_amount) }],
    });

    const { data: issued, error: issueError } = await db.rpc("store_mark_invoice_issued", {
      p_quote_id: quote.quote_id, p_invoice_payload: invoicePayload,
    });
    if (issueError || issued !== true) throw issueError || new Error("Could not activate invoice quote");

    return reply({
      ok: true, invoice_url: invoiceUrl, quote: {
        id: quote.quote_id, product_number: quote.product_number, stars_amount: quote.stars_amount,
        currency: "XTR", estimated_gross_usd: quote.estimated_gross_usd,
        cashback_usd: quote.cashback_usd, referral_commission_usd: quote.referral_commission_usd,
        expires_at: quote.expires_at,
      }, crypto_payouts_enabled: false,
    });
  } catch (error) {
    console.error("Store invoice request failed:", error instanceof Error ? error.message : error);
    return reply({ error: error instanceof Error ? error.message : "Store request failed" }, 400);
  }
});
