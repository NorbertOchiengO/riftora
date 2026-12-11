// RIFTORA transactional email. Sender and recipients come from environment
// secrets only (no defaults): EMAIL_FROM, NOTIFY_EMAIL, optional EMAIL_REPLY_TO.
// Every user-supplied value is HTML-escaped; header values are single-line.

export type MailEnv = {
  RESEND_API_KEY?: string;
  EMAIL_FROM?: string;
  NOTIFY_EMAIL?: string;
  EMAIL_REPLY_TO?: string;
};

export function escapeHtml(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Header-safe: no line breaks, bounded length. */
export function oneLine(v: string, max = 200): string {
  return v.replace(/[\r\n]+/g, " ").slice(0, max);
}

const FOREST = "#0F3D3A";
const SAND = "#F2E6D6";
const MUTED = "#4b6a66";

function table(rows: [string, string][]): string {
  return `<table style="border-collapse:collapse;border:1px solid #d8c2a2;background:#faf5ec;">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="padding:6px 12px;color:${MUTED};vertical-align:top;">${escapeHtml(k)}</td><td style="padding:6px 12px;color:${FOREST};">${escapeHtml(v)}</td></tr>`,
    )
    .join("")}</table>`;
}

function shell(heading: string, inner: string): string {
  return `<div style="font-family:Arial,Helvetica,sans-serif;max-width:560px;background:${SAND};padding:24px;color:${FOREST};">
  <p style="margin:0;font-size:12px;letter-spacing:.18em;font-weight:bold;">RIFTORA</p>
  <h2 style="margin:6px 0 2px;color:${FOREST};">${escapeHtml(heading)}</h2>
  <p style="color:${MUTED};margin:0 0 16px;font-size:13px;">Journeys Beyond the Ordinary.</p>
  ${inner}
</div>`;
}

export type RequestSummary = {
  name: string;
  email: string;
  phone: string | null;
  experienceTitle: string | null;
  interestLabel?: string | null;
  preferredDate: string | null;
  guests: number | null;
  message: string;
  reference?: string;
};

const dash = (v: string | number | null | undefined) => (v === null || v === undefined || v === "" ? "—" : String(v));

/** To the RIFTORA team. */
export function businessEmail(kind: "enquiry" | "booking", r: RequestSummary) {
  const isBooking = kind === "booking";
  const rows: [string, string][] = [];
  if (r.reference) rows.push(["Reference", r.reference]);
  rows.push(
    ["Name", r.name],
    ["Email", r.email],
    ["Phone", dash(r.phone)],
    [isBooking ? "Experience" : "Experience", r.experienceTitle ?? "General enquiry"],
  );
  if (!isBooking && r.interestLabel) rows.push(["Interested in", r.interestLabel]);
  rows.push([isBooking ? "Requested date" : "Preferred date", dash(r.preferredDate)], ["Travellers", dash(r.guests)]);
  const intro = isBooking
    ? `<p style="margin:0 0 12px;">A booking <strong>request</strong> is waiting for review. It stays <strong>pending</strong> until a team member confirms it in the dashboard.</p>`
    : "";
  const html = shell(
    isBooking ? "New booking request" : "New enquiry",
    `${intro}${table(rows)}<h3 style="color:${FOREST};">Message</h3><p style="white-space:pre-wrap;">${escapeHtml(r.message || "—")}</p>`,
  );
  const subject = oneLine(
    isBooking
      ? `New RIFTORA booking request ${r.reference ?? ""} — ${r.experienceTitle ?? ""}`.trim()
      : `New RIFTORA enquiry from ${r.name}${r.experienceTitle ? ` — ${r.experienceTitle}` : ""}`,
  );
  return { subject, html };
}

/** To the customer: an acknowledgement, never a confirmation. */
export function customerEmail(kind: "enquiry" | "booking", r: RequestSummary) {
  const isBooking = kind === "booking";
  if (isBooking) {
    const html = shell(
      "We've received your booking request",
      `<p>Hi ${escapeHtml(r.name)},</p>
       <p>Thank you for choosing RIFTORA. We've received your request for <strong>${escapeHtml(r.experienceTitle ?? "your experience")}</strong>.</p>
       <p><strong>This is not a confirmation.</strong> Your request is pending until our team reviews it and confirms it with you. Please don't make travel arrangements until you hear from us.</p>
       ${table([
         ["Reference", dash(r.reference)],
         ["Requested date", dash(r.preferredDate)],
         ["Travellers", dash(r.guests)],
       ])}
       <p style="color:${MUTED};font-size:13px;">Keep your reference when you get in touch about this request.</p>`,
    );
    return { subject: oneLine(`We've received your RIFTORA booking request ${r.reference ?? ""}`.trim()), html };
  }
  const html = shell(
    "Thanks for your enquiry",
    `<p>Hi ${escapeHtml(r.name)},</p>
     <p>We've received your enquiry${r.experienceTitle ? ` about <strong>${escapeHtml(r.experienceTitle)}</strong>` : ""} and a member of the RIFTORA team will reply to you by email.</p>
     <h3 style="color:${FOREST};">What you sent</h3><p style="white-space:pre-wrap;">${escapeHtml(r.message)}</p>`,
  );
  return { subject: "We've received your RIFTORA enquiry", html };
}

export function reviewNoticeEmail(r: { authorName: string; experienceTitle: string; rating: number; title: string; body: string }) {
  const html = shell(
    "A review is waiting for approval",
    `${table([
      ["Name", r.authorName],
      ["Experience", r.experienceTitle],
      ["Rating", `${r.rating} / 5`],
      ["Headline", r.title],
    ])}<p style="white-space:pre-wrap;">${escapeHtml(r.body)}</p>
     <p style="color:${MUTED};font-size:13px;">It is not public. Only an owner can approve it.</p>`,
  );
  return { subject: oneLine(`RIFTORA review awaiting approval from ${r.authorName}`), html };
}

export function mailConfigured(env: MailEnv): boolean {
  return !!(env.RESEND_API_KEY && env.EMAIL_FROM);
}

/** Resolves true when Resend accepted the message. Never throws. */
export async function sendEmail(
  env: MailEnv,
  msg: { to: string[]; subject: string; html: string; replyTo?: string },
  fetchImpl: typeof fetch = fetch,
): Promise<boolean> {
  if (!mailConfigured(env) || msg.to.length === 0) return false;
  try {
    const res = await fetchImpl("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${env.RESEND_API_KEY}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: env.EMAIL_FROM,
        to: msg.to,
        subject: oneLine(msg.subject),
        html: msg.html,
        ...(msg.replyTo ? { reply_to: oneLine(msg.replyTo) } : {}),
      }),
    });
    if (!res.ok) {
      console.error("Resend rejected the message:", res.status);
      return false;
    }
    return true;
  } catch (err) {
    console.error("Email send failed:", (err as Error)?.message);
    return false;
  }
}

export function notifyList(env: MailEnv): string[] {
  return (env.NOTIFY_EMAIL ?? "").split(",").map((a) => a.trim()).filter(Boolean);
}

// ---------------------------------------------------------------------------
// Booking and departure communications. Sent only after the database confirms
// the matching state (see booking-notify / departure-notify).
// ---------------------------------------------------------------------------
export type DepartureInfo = {
  experienceTitle: string;
  name?: string | null;
  date: string;
  returnDate?: string | null;
  meetingPoint?: string | null;
  meetingTime?: string | null;
  location?: string | null;
  publicNotes?: string | null;
};
const dep = (d?: DepartureInfo | null): [string, string][] =>
  d
    ? [
        ["Departure", `${d.date}${d.returnDate && d.returnDate !== d.date ? ` to ${d.returnDate}` : ""}`],
        ...(d.location ? ([["Departing from", d.location]] as [string, string][]) : []),
        ...(d.meetingPoint ? ([["Meeting point", d.meetingPoint]] as [string, string][]) : []),
        ...(d.meetingTime ? ([["Meeting time", d.meetingTime.slice(0, 5)]] as [string, string][]) : []),
      ]
    : [];

export type BookingMail = { name: string; reference: string; experienceTitle: string; preferredDate?: string | null; guests?: number | null; departure?: DepartureInfo | null };

export function bookingStatusEmail(kind: "confirmed" | "rejected" | "cancelled", b: BookingMail) {
  const rows: [string, string][] = [
    ["Reference", b.reference],
    ["Experience", b.experienceTitle],
    ...(b.departure ? dep(b.departure) : b.preferredDate ? ([["Date", b.preferredDate]] as [string, string][]) : []),
    ...(b.guests ? ([["Travellers", String(b.guests)]] as [string, string][]) : []),
  ];
  if (kind === "confirmed") {
    return {
      subject: oneLine(`Your RIFTORA booking is confirmed ${b.reference}`),
      html: shell("Your booking is confirmed", `<p>Hi ${escapeHtml(b.name)},</p><p>Good news: our team has confirmed your booking.</p>${table(rows)}<p style="color:${MUTED};font-size:13px;">We'll be in touch with preparation details. Keep your reference handy when you contact us.</p>`),
    };
  }
  if (kind === "rejected") {
    return {
      subject: oneLine(`About your RIFTORA booking request ${b.reference}`),
      html: shell("We couldn't confirm your request", `<p>Hi ${escapeHtml(b.name)},</p><p>Thank you for your interest. Unfortunately we aren't able to confirm this request.</p>${table(rows)}<p>You're welcome to reply to this email and we'll help you find another date or experience.</p>`),
    };
  }
  return {
    subject: oneLine(`Your RIFTORA booking has been cancelled ${b.reference}`),
    html: shell("Your booking has been cancelled", `<p>Hi ${escapeHtml(b.name)},</p><p>This booking has been cancelled.</p>${table(rows)}<p>If you didn't expect this, please reply to this email.</p>`),
  };
}

export function departureEmail(kind: "changed" | "cancelled" | "reminder", b: BookingMail, extra?: { note?: string | null; reason?: string | null }) {
  const rows: [string, string][] = [["Reference", b.reference], ["Experience", b.experienceTitle], ...dep(b.departure)];
  const note = extra?.note ? `<p style="white-space:pre-wrap;">${escapeHtml(extra.note)}</p>` : "";
  if (kind === "cancelled") {
    return {
      subject: oneLine(`Your RIFTORA departure has been cancelled ${b.reference}`),
      html: shell("Your departure has been cancelled", `<p>Hi ${escapeHtml(b.name)},</p><p>We're sorry: this departure has been cancelled.${extra?.reason ? ` Reason: ${escapeHtml(extra.reason)}.` : ""}</p>${table(rows)}${note}<p>Our team will contact you about alternatives.</p>`),
    };
  }
  if (kind === "changed") {
    return {
      subject: oneLine(`Update to your RIFTORA departure ${b.reference}`),
      html: shell("Your departure details have changed", `<p>Hi ${escapeHtml(b.name)},</p><p>Some details of your departure have been updated. Please check the current details below.</p>${table(rows)}${note}`),
    };
  }
  return {
    subject: oneLine(`Your RIFTORA trip is coming up ${b.reference}`),
    html: shell("Your trip is coming up", `<p>Hi ${escapeHtml(b.name)},</p><p>A reminder that your trip is approaching.</p>${table(rows)}${note}<p style="color:${MUTED};font-size:13px;">Reply to this email if anything has changed for you.</p>`),
  };
}

export function staffInviteEmail(p: { name: string; inviterName?: string | null; signInUrl: string; existing: boolean }) {
  return {
    subject: "You've been invited to the RIFTORA team dashboard",
    html: shell(
      "Join the RIFTORA team",
      `<p>Hi ${escapeHtml(p.name)},</p><p>${p.inviterName ? `${escapeHtml(p.inviterName)} has invited you` : "You have been invited"} to the RIFTORA team dashboard${p.existing ? " using your existing account" : ""}.</p>
       <p><a href="${escapeHtml(p.signInUrl)}" style="color:${FOREST};font-weight:bold;">${p.existing ? "Sign in to the dashboard" : "Accept the invitation"}</a></p>
       <p style="color:${MUTED};font-size:13px;">You'll only see the areas you've been given access to. If you weren't expecting this, you can ignore this email.</p>`,
    ),
  };
}

// ---------------------------------------------------------------------------
// Shop: paid-order confirmation (customer) and notice (team)
// ---------------------------------------------------------------------------
export type OrderMail = {
  reference: string;
  name: string;
  currency: string;
  total: number;
  method: "mpesa" | "card";
  receipt?: string | null;
  items: { name: string; qty: number; unit: number }[];
  delivery?: string | null;
};
const money = (n: number, cur: string) => `${cur} ${Number(n).toLocaleString("en-KE", { maximumFractionDigits: 2 })}`;
function orderRows(o: OrderMail): [string, string][] {
  return [
    ["Order", o.reference],
    ...o.items.map((i): [string, string] => [`${i.qty} x ${i.name}`, money(i.unit * i.qty, o.currency)]),
    ["Amount paid", money(o.total, o.currency)],
    ["Paid with", o.method === "mpesa" ? "M-Pesa" : "Card"],
    ...(o.receipt ? ([[o.method === "mpesa" ? "M-Pesa confirmation" : "Payment reference", o.receipt]] as [string, string][]) : []),
  ];
}
export function orderConfirmationEmail(o: OrderMail) {
  return {
    subject: oneLine(`Your RIFTORA order is confirmed ${o.reference}`),
    html: shell("Thank you, your payment is received", `<p>Hi ${escapeHtml(o.name)},</p><p>We have received your payment. Here is your order.</p>${table(orderRows(o))}<p style="color:${MUTED};font-size:13px;">The team will be in touch about delivery. Keep your order number handy if you contact us.</p>`),
  };
}
export function orderTeamEmail(o: OrderMail, customerEmail: string) {
  return {
    subject: oneLine(`Paid order ${o.reference}: ${money(o.total, o.currency)}`),
    html: shell("A shop order was paid", `${table([...orderRows(o), ["Customer", `${o.name} <${customerEmail}>`], ...(o.delivery ? ([["Delivery notes", o.delivery]] as [string, string][]) : [])])}<p style="color:${MUTED};font-size:13px;">Open the Shop section of the dashboard to pack and dispatch.</p>`),
  };
}
