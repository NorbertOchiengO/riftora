import { createClient } from "@supabase/supabase-js";

// Only the public (anon / publishable) key may ever be used in the browser.
// The service-role key must never be referenced from frontend code.
export const SUPABASE_URL = (import.meta.env.VITE_SUPABASE_URL ?? "").trim();
const anonKey = (import.meta.env.VITE_SUPABASE_ANON_KEY ?? "").trim();

export const isSupabaseConfigured = Boolean(SUPABASE_URL && anonKey);

// `null` when the environment variables are missing, so the public site still
// renders (with friendly "not available" states) instead of crashing at import.
export const supabase = isSupabaseConfigured
  ? createClient(SUPABASE_URL, anonKey, {
      auth: { persistSession: true, autoRefreshToken: true },
    })
  : null;

export const SUPABASE_ANON_KEY = anonKey;
