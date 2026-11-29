// Shared request handling for the public Edge Functions.

export const MAX_BODY_BYTES = 16 * 1024;

/**
 * CORS: set ALLOWED_ORIGINS (comma-separated, e.g. https://riftora.example)
 * to restrict browsers to your site. If unset, any origin is allowed; the
 * functions are public by design and protected by validation + rate limits,
 * not by CORS.
 */
export function corsHeaders(req: Request, allowed: string | undefined): Record<string, string> {
  const origin = req.headers.get("origin");
  const list = (allowed ?? "").split(",").map((s) => s.trim().replace(/\/$/, "")).filter(Boolean);
  const base: Record<string, string> = {
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
    "Access-Control-Max-Age": "600",
    Vary: "Origin",
  };
  if (list.length === 0) return { ...base, "Access-Control-Allow-Origin": "*" };
  if (origin && list.includes(origin)) return { ...base, "Access-Control-Allow-Origin": origin };
  return base; // no allow-origin header: browsers block the response
}

export function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

export type Parsed = { ok: true; body: Record<string, unknown> } | { ok: false; response: Response };

/** POST + JSON object + size cap. */
export async function readJson(req: Request, headers: Record<string, string>): Promise<Parsed> {
  if (req.method !== "POST") return { ok: false, response: json({ error: "Method not allowed" }, 405, headers) };
  const declared = Number(req.headers.get("content-length") ?? 0);
  if (declared > MAX_BODY_BYTES) return { ok: false, response: json({ error: "Request too large." }, 413, headers) };
  const raw = await req.text().catch(() => null);
  if (raw === null || raw.length > MAX_BODY_BYTES) return { ok: false, response: json({ error: "Request too large." }, 413, headers) };
  try {
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error();
    return { ok: true, body: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, response: json({ error: "Invalid request body." }, 400, headers) };
  }
}

/** Honeypot: real visitors leave `website` empty. */
export const isBot = (body: Record<string, unknown>) => typeof body.website === "string" && body.website.trim() !== "";
