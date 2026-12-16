import { supabase } from "./supabase.js";
import { experiences as builtIn } from "../data/experiences.js";
import { categories } from "../data/categories.js";

/** Escape text used inside a PostgREST `or(...)` filter. */
export const orSafe = (s) => String(s).trim().replace(/[%_\\,()*"']/g, " ").replace(/\s+/g, " ").slice(0, 60);

export const builtInTitle = (id) => builtIn.find((e) => e.id === id)?.title ?? id ?? "—";
export const categoryName = (slug) => categories.find((c) => c.id === slug)?.name ?? slug ?? "Uncategorised";

/** Aggregated numbers for the dashboards. Role-filtered inside the database. */
export async function loadStats(months = 6) {
  const { data, error } = await supabase.rpc("dashboard_stats", { p_months: months });
  if (error) return { error: "Couldn't load the dashboard figures." };
  return { stats: data ?? {} };
}

/**
 * Global search. Each source is queried only if the person's role allows it;
 * the database enforces the same rule, so a hidden source would return nothing
 * even if this check were bypassed.
 */
export async function globalSearch(term, can) {
  const q = orSafe(term);
  if (q.length < 2) return [];
  const like = `%${q}%`;
  const jobs = [];
  if (can.bookings)
    jobs.push(
      supabase.from("bookings").select("id, reference, customer_name, experience_title, status").or(`reference.ilike.${like},customer_name.ilike.${like},customer_email.ilike.${like},experience_title.ilike.${like}`).order("created_at", { ascending: false }).limit(5)
        .then(({ data }) => (data ?? []).map((r) => ({ type: "Booking", key: `b-${r.id}`, title: `${r.reference} · ${r.customer_name}`, sub: `${r.experience_title} · ${r.status}`, tab: "bookings", q: r.reference }))),
    );
  if (can.enquiries)
    jobs.push(
      supabase.from("enquiries").select("id, name, email, experience_title, status").or(`name.ilike.${like},email.ilike.${like},experience_title.ilike.${like}`).order("created_at", { ascending: false }).limit(5)
        .then(({ data }) => (data ?? []).map((r) => ({ type: "Enquiry", key: `e-${r.id}`, title: r.name, sub: `${r.experience_title ?? "General"} · ${r.status}`, tab: "enquiries", q: r.email }))),
    );
  if (can.bookings || can.enquiries)
    jobs.push(
      supabase.rpc("customer_list", { p_search: q, p_limit: 5, p_offset: 0 })
        .then(({ data }) => (data ?? []).map((r) => ({ type: "Customer", key: `c-${r.email}`, title: r.name, sub: r.email, tab: "customers", q: r.email }))),
    );
  // Experience rows are readable by every active team member.
  jobs.push(
    supabase.from("experiences").select("id, title, status").ilike("title", like).limit(5)
      .then(({ data }) => (data ?? []).map((r) => ({ type: "Experience", key: `x-${r.id}`, title: r.title ?? builtInTitle(r.id), sub: r.status, tab: "experiences", q: r.title ?? r.id }))),
  );
  const staticHits = builtIn.filter((e) => e.title.toLowerCase().includes(q.toLowerCase())).slice(0, 5)
    .map((e) => ({ type: "Experience", key: `s-${e.id}`, title: e.title, sub: "Built-in", tab: "experiences", q: e.title }));
  const lists = await Promise.all(jobs.map((j) => j.catch(() => [])));
  const all = lists.flat();
  const seen = new Set(all.filter((r) => r.type === "Experience").map((r) => r.title));
  return [...all, ...staticHits.filter((s) => !seen.has(s.title))];
}

/** Notification feed derived from live counts (nothing is stored or faked). */
export function buildNotifications(stats, can) {
  const out = [];
  const b = stats?.bookings, e = stats?.enquiries;
  if (can.bookings && b) {
    const n = b.by_status?.pending ?? 0;
    if (n) out.push({ key: "b-pending", text: `${n} booking request${n === 1 ? "" : "s"} waiting for a decision`, tab: "bookings", f: "pending" });
    if (b.follow_ups_due) out.push({ key: "b-fu", text: `${b.follow_ups_due} booking follow-up${b.follow_ups_due === 1 ? "" : "s"} due`, tab: "bookings", f: "pending" });
  }
  if (can.enquiries && e) {
    const n = e.by_status?.new ?? 0;
    if (n) out.push({ key: "e-new", text: `${n} new enquir${n === 1 ? "y" : "ies"}`, tab: "enquiries", f: "new" });
    if (e.unassigned) out.push({ key: "e-un", text: `${e.unassigned} enquir${e.unassigned === 1 ? "y is" : "ies are"} unassigned`, tab: "enquiries", f: "unassigned" });
    if (e.follow_ups_due) out.push({ key: "e-fu", text: `${e.follow_ups_due} enquiry follow-up${e.follow_ups_due === 1 ? "" : "s"} due`, tab: "enquiries", f: "followup" });
  }
  const r = stats?.reviews?.pending;
  if (can.reviews && r) out.push({ key: "r", text: `${r} review${r === 1 ? "" : "s"} awaiting moderation`, tab: "reviews", f: "pending" });
  return out;
}
