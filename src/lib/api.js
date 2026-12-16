import {
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  isSupabaseConfigured,
} from "./supabase.js";

export class ApiError extends Error {
  constructor(message, { status = 0, fieldErrors } = {}) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fieldErrors = fieldErrors;
  }
}

/**
 * POST JSON to a public Supabase Edge Function.
 * Resolves with the parsed `{ ok: true, ... }` body or throws ApiError.
 */
export async function postFunction(name, payload) {
  if (!isSupabaseConfigured) {
    throw new ApiError(
      "This form isn't connected to the server yet. Please try again later.",
    );
  }

  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
        apikey: SUPABASE_ANON_KEY,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiError(
      "We couldn't reach the server. Check your connection and try again.",
    );
  }

  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) {
    throw new ApiError(
      body?.error || `Something went wrong (${res.status}). Please try again.`,
      { status: res.status, fieldErrors: body?.fieldErrors },
    );
  }
  return body;
}
