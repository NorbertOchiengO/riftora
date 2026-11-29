# RIFTORA: Trip Operations delivery report

Date: 26 Nov 2026. Everything below was built and tested **locally**. Nothing has been deployed or applied to a live
Supabase project, and no real Resend, Auth-invite or Storage call has been made.

## Implemented vs. needs your action

| Implemented in code (and what was tested) | Needs credentials, manual configuration or deployment |
| --- | --- |
| Migration 5: departures, capacity, manifests, guides, assignments, itineraries, checklists, notifications, invitations, customers, audit | Apply migration 5 to your Supabase project (after 1 to 4) |
| `staff-invite`, `booking-notify`, `departure-notify`, extended `booking-request` | `supabase functions deploy ...`; set `SITE_URL`, `RESEND_API_KEY`, `EMAIL_FROM` |
| Operations dashboard, departure pages, guides, Team invitations, notification centre, set-password screen, public departure picker | Add `<SITE_URL>/admin` to Auth redirect URLs; configure Auth SMTP and the invite email template |
| Payments off-switch (default off) | Nothing. Do **not** deploy or configure the payment functions yet |
| Reminder generator `generate_ops_reminders()` | Schedule it daily (pg_cron) if you want reminders when nobody opens the dashboard |

## 1. Files created
- `supabase/migrations/20261125090000_trip_operations_invitations_notifications.sql`
- `supabase/functions/_shared/staff.ts`, `supabase/functions/{staff-invite,booking-notify,departure-notify}/index.ts`
- `supabase/tests/ops_tests.sql`, `staff.test.ts`, `concurrency_test.sh`
- `riftora/src/lib/opsApi.js`
- `riftora/src/components/admin/OperationsPanel.jsx`, `admin/ops/{shared,ManifestTab,GuidesTab,GuidesDirectory,ItineraryTab,ChecklistTab,DepartureForm,DepartureDetail}.jsx`, `admin/shell/NotificationCentre.jsx`
- `DELIVERY_REPORT.md`

## 2. Files modified
`supabase/functions/_shared/{handlers,rules,email,shop}.ts`, `supabase/config.toml`, `supabase/tests/{local_shim.sql,handlers.test.ts,shop.test.ts,README.md}`, `riftora/src/lib/auth.jsx`, `pages/Admin.jsx`, `components/admin/{shell/Shell,BookingsPanel,StaffPanel,ui}.jsx`, `components/BookingEnquiry.jsx`, `data/faqs.js`, `riftora/README.md`.

## 3. Migrations
One new: `20261125090000_trip_operations_invitations_notifications.sql`. Re-runnable (applied twice on a fresh database and on one with data, with no errors).

## 4. Existing tables reused
`bookings` (new columns only), `enquiries` (customer link), `staff_profiles` (new permission), `experiences` (departures reference them), `audit_log`, `request_log` (rate limits), `experience_availability` (still used by bookings without a departure). Nothing deleted or renamed.

## 5. New relationships and constraints
`trip_departures` to experience id; `bookings.departure_id` to `trip_departures`; `bookings.customer_id` and `enquiries.customer_id` to `customers`; `departure_assignments` to departures and guides (one active leader and one active row per guide per departure); `departure_tasks`, `departure_itinerary_items`, `departure_ops_notes`, `booking_traveller_details`, `booking_emails (booking, dedupe_key)` unique; `notifications (user, dedupe_key)` unique; one pending invitation per email; capacity 1 to 5000; no deletes granted on departures, assignments or notifications. Capacity, status transitions, date rules and frozen completed or cancelled departures are enforced by triggers, not by the UI.

## 6. New Edge Functions
`staff-invite` (owner), `booking-notify` (bookings permission), `departure-notify` (operations permission). `booking-request` extended.

## 7. Dashboard improvements
Notification centre (persistent, read, history, deep links) replaces the old counter; Trip Operations in the sidebar; departure status badges; first-login password screen; invitation UI; Operations permission switch. The existing layout, colours and every existing page were kept. I did not copy the template; this is a selective polish within the existing shell.

## 8. Trip Operations functionality
Overview (upcoming, needing preparation, fully booked, places still open, in progress, recently completed, no trip leader, outstanding tasks, all computed from real rows); departure list; create and edit; only-valid status moves; manifest with search, filter, sort, count and CSV export (formula-injection safe); guides directory and assignments with history and overlap warnings; itinerary with traveller-view preview; checklist from an owner-editable template with completer tracking and safety reminders (stated as not a substitute for your own procedures); private notes.

## 9. Invitation workflow
Owner form (name, email, Booking, Enquiry or Operations staff, or custom). Function: verifies JWT, loads the caller's profile, requires an active owner, validates preset and permissions (never owner), refuses duplicates and existing team members, uses `inviteUserByEmail` (or emails a sign-in notice to an existing account), creates the profile with only the chosen permissions, records the invitation. Pending, accepted, expired and cancelled states, resend, cancel (switches access off, never deletes). Activate, deactivate and permission editing stay in the Team list, protected by the existing no-self-grant and last-owner rules.

## 10. Email and notification improvements
Customer emails: acknowledgement (existing, worded as received, not confirmed), confirmed, rejected, cancelled, departure changed, departure cancelled, reminder. Confirmation is sent only when the database says `confirmed`, once per status. Notifications cover every event in the brief, de-duplicated by key.

## 11. Security and RLS changes
RLS on every new table; column-level grants; emergency contacts and private notes only for operations; booking staff see manifests without emergency data; `notify_*` and `auth_user_id_by_email` are not callable by clients; functions never trust client roles or user ids; audit triggers on departures, assignments, tasks, guides, itinerary and invitations.

## 12. Tests actually executed (all local)
- SQL on local Postgres 16: rls 44, cms 82, shop 56, **ops 140**, all passing. Fresh build from all five migrations, then migration 5 re-applied: no errors.
- **Concurrency:** two real parallel sessions racing for the last seats: the second waited 2 s on the first's lock and was refused; 1 confirmed, 2 of 3 seats used.
- Function handlers (node, mocked Supabase and Resend): handlers 29, shop 24, staff 27, all passing.
- Browser (Chromium, against a **model** of the database rules): operations suite 61/61; older dashboard suite output unchanged from before; public journeys and shop payment flows re-run with no errors.

## 13. Build and lint
`npm run lint` and `npm run build` **could not be run**: this environment has no network and no `oxlint` or `vite`. As a substitute I compiled the whole app with esbuild (succeeds) and scanned for unused imports (none). Please run both before deploying.

## 14. Outstanding issues and honest limits
- Not tested against real Supabase, Resend, Auth invite emails or Deno. The model database in the browser tests is a stand-in.
- Supabase invite links expire by the Auth OTP setting (max 24 h); our 7-day period is informational. Use Resend. The resend fallback for an already-registered but never-signed-in invitee uses `generateLink` and is unverified.
- A pre-existing account counts as "accepted" in the list once it has ever signed in.
- Cancelling a departure does not cancel its bookings automatically (deliberate: staff review them, then use the cancellation email button).
- Checklist template content is a starter set; review it with your guides and safety lead.
- No scheduled job exists until you set one up for reminders.
- The CSV button does nothing inside the sandboxed preview page; it works in the real app.
- The browser test files and the stand-in database live outside the repo and are not included.

## 15. Required environment variables
Existing: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`; function secrets `RESEND_API_KEY`, `EMAIL_FROM`, `NOTIFY_EMAIL`, optional `EMAIL_REPLY_TO`, `ALLOWED_ORIGINS`, `BUSINESS_TIMEZONE`, `RATE_LIMIT_SALT`. New: `SITE_URL`. Leave `SHOP_PAYMENTS_ENABLED` unset.

## 16. Manual Supabase configuration
Auth redirect URL `<SITE_URL>/admin`; Auth SMTP and invite template; Email OTP expiry; optional pg_cron job for `generate_ops_reminders()`; first owner as before.

## 17. Deployment instructions
1. Back up, confirm the target project, then apply migration 5.
2. `supabase secrets set SITE_URL=https://your-domain`
3. `supabase functions deploy staff-invite booking-notify departure-notify booking-request`
4. Do **not** deploy `shop-checkout`, `shop-order-status`, `mpesa-callback`, `stripe-webhook`.
5. Run `npm run lint && npm run build`, deploy the site.
6. Check: invite yourself with a second address; confirm departure capacity with two bookings; cancel one and see the places return.

## 18. Intentionally deferred
Merchandise payments (code kept, inactive, default off); customer portal, accounts and login (only stable customer ids and separated internal notes are prepared); automated cancellation of bookings on departure cancel; SMS and WhatsApp reminders; scheduled reminders until a job is configured; revenue figures.
