import { SUPABASE_ANON_KEY, SUPABASE_URL } from "./supabase.js";
import { supabase } from "./supabase.js";

/**
 * Call a staff-only Edge Function with the signed-in person's own token.
 * The function re-checks who they are and what they may do; nothing here is trusted.
 * Resolves to the parsed body; throws Error(message) with a readable message.
 */
export async function callStaffFunction(name, payload) {
  const { data } = await supabase.auth.getSession();
  const token = data?.session?.access_token;
  if (!token) throw new Error("Please sign in again.");
  let res;
  try {
    res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, apikey: SUPABASE_ANON_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new Error("We couldn't reach the server. Check your connection and try again.");
  }
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.ok) {
    const e = new Error(body?.error || `Something went wrong (${res.status}).`);
    e.code = body?.code; e.fieldErrors = body?.fieldErrors; e.status = res.status;
    throw e;
  }
  return body;
}

/** Valid next states for a departure, mirroring the database rules (the database still enforces them). */
export const DEPARTURE_STATUSES = ["planning", "open", "fully_booked", "confirmed", "preparation", "in_progress", "completed", "cancelled"];
// "Fully booked" is set automatically when the last seat is taken, so it is never offered as a button.
export const NEXT_STATUS = {
  planning: ["open", "confirmed", "cancelled"],
  open: ["planning", "confirmed", "cancelled"],
  fully_booked: ["open", "confirmed", "cancelled"],
  confirmed: ["open", "preparation", "cancelled"],
  preparation: ["confirmed", "in_progress", "cancelled"],
  in_progress: ["completed"],
  completed: [],
  cancelled: [],
};
export const STATUS_LABEL = {
  planning: "Planning", open: "Open for bookings", fully_booked: "Fully booked", confirmed: "Confirmed",
  preparation: "Preparation", in_progress: "In progress", completed: "Completed", cancelled: "Cancelled",
};
