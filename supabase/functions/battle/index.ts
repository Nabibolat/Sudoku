import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2.95.0";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function toHex(buffer: ArrayBuffer) {
  return Array.from(new Uint8Array(buffer), b => b.toString(16).padStart(2, "0")).join("");
}
async function hmac(keyBytes: Uint8Array, message: string) {
  const key = await crypto.subtle.importKey("raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message)));
}
function safeEqual(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
function secretKey() {
  const legacy = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (legacy) return legacy;
  try {
    const keys = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    return typeof keys.default === "string" ? keys.default : null;
  } catch { return null; }
}
async function authenticate(initData: string) {
  const botToken = Deno.env.get("TELEGRAM_BOT_TOKEN");
  if (!botToken || !initData || initData.length > 10_000) throw new Error("Telegram authentication unavailable");
  const params = new URLSearchParams(initData);
  const received = params.get("hash") || "";
  if (!/^[a-f0-9]{64}$/i.test(received)) throw new Error("Invalid Telegram signature");
  const fields = [...params.entries()].filter(([key]) => key !== "hash").sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${k}=${v}`).join("\n");
  const calculated = toHex(await hmac(await hmac(new TextEncoder().encode("WebAppData"), botToken), fields));
  if (!safeEqual(calculated, received.toLowerCase())) throw new Error("Telegram signature verification failed");
  const authDate = Number(params.get("auth_date"));
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(authDate) || authDate > now + 60 || now - authDate > 86_400) throw new Error("Telegram session expired");
  const rawUser = params.get("user");
  if (!rawUser) throw new Error("Telegram user is missing");
  const user = JSON.parse(rawUser);
  if (!Number.isSafeInteger(user?.id) || user.id <= 0) throw new Error("Invalid Telegram user");
  return String(user.id);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return response({ error: "Method not allowed" }, 405);
  try {
    const body = await req.json();
    const playerId = await authenticate(typeof body?.initData === "string" ? body.initData : "");
    const url = Deno.env.get("SUPABASE_URL");
    const key = secretKey();
    if (!url || !key) return response({ error: "Database connection is not configured" }, 503);
    const admin = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });
    const { error: profileError } = await admin.from("player_profiles").upsert({ telegram_id: playerId, updated_at: new Date().toISOString() }, { onConflict: "telegram_id" });
    if (profileError) throw profileError;

    const action = body?.action;
    let result;
    if (action === "join") {
      const { data, error } = await admin.rpc("battle_join", { p_player_id: playerId });
      if (error) throw error;
      result = data;
    } else if (action === "status") {
      const { data, error } = await admin.rpc("battle_status", { p_player_id: playerId });
      if (error) throw error;
      result = data;
    } else if (action === "cancel") {
      const { data, error } = await admin.rpc("battle_cancel", { p_player_id: playerId });
      if (error) throw error;
      result = data;
    } else if (action === "finish") {
      const matchId = typeof body?.matchId === "string" ? body.matchId : "";
      const grid = body?.grid;
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(matchId) ||
          !Array.isArray(grid) || grid.length !== 9 || grid.some((row: unknown) => !Array.isArray(row) || row.length !== 9 || row.some((n: unknown) => !Number.isInteger(n) || n < 1 || n > 9))) {
        return response({ error: "Invalid completed board" }, 400);
      }
      const { data, error } = await admin.rpc("battle_finish", { p_player_id: playerId, p_match_id: matchId, p_grid: grid });
      if (error) throw error;
      result = data;
    } else {
      return response({ error: "Unknown battle action" }, 400);
    }
    return response({ ok: true, ...result });
  } catch (error) {
    console.error("Battle request failed:", error);
    return response({ error: error instanceof Error ? error.message : "Battle request failed" }, 400);
  }
});
