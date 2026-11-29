// Database-backed rate limiting that survives across function instances.
// Only a salted SHA-256 of the email/IP is stored, never the raw value.

type Db = {
  from: (t: string) => any; // supabase-js client (service role)
};

export async function hashKey(value: string, salt: string): Promise<string> {
  const data = new TextEncoder().encode(`${salt}:${value.toLowerCase()}`);
  const buf = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export function clientIp(req: Request): string | null {
  const direct = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-real-ip");
  if (direct) return direct.trim().slice(0, 64);
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim().slice(0, 64);
  return null;
}

/**
 * Returns true when the caller is over the limit. Otherwise records this
 * attempt. Fails open on database errors: the insert itself is still validated.
 * (Count-then-insert is not atomic; a burst can overshoot slightly.)
 */
export async function limited(db: Db, scope: string, value: string | null, max: number, windowSeconds: number, salt: string): Promise<boolean> {
  if (!value) return false;
  const key = await hashKey(value, salt);
  const since = new Date(Date.now() - windowSeconds * 1000).toISOString();
  const { count, error } = await db
    .from("request_log")
    .select("id", { count: "exact", head: true })
    .eq("scope", scope)
    .eq("key_hash", key)
    .gte("created_at", since);
  if (error) {
    console.error("Rate-limit lookup failed:", error.message);
    return false;
  }
  if ((count ?? 0) >= max) return true;
  const { error: insertError } = await db.from("request_log").insert({ scope, key_hash: key });
  if (insertError) console.error("Rate-limit insert failed:", insertError.message);
  return false;
}

/** Housekeeping: drop entries older than a day. Safe to call occasionally. */
export async function sweep(db: Db): Promise<void> {
  const cutoff = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  await db.from("request_log").delete().lt("created_at", cutoff);
}
