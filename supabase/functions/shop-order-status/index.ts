import { createClient } from "npm:@supabase/supabase-js@2";
import { handleShopOrderStatus } from "../_shared/shop.ts";

Deno.serve((req) => {
  const env = Deno.env.toObject();
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) {
    return new Response(JSON.stringify({ error: "Server not configured" }), { status: 500 });
  }
  const db = createClient(env.SUPABASE_URL, env.SUPABASE_SERVICE_ROLE_KEY, { auth: { persistSession: false } });
  return handleShopOrderStatus(req, { db, env });
});
