# RIFTORA — Journeys Beyond the Ordinary.

RIFTORA is a Kenyan travel and experience-discovery platform for individuals, couples, families and groups. Visitors
browse experiences by category, then either **send an enquiry** or, for experiences that allow it, **send a booking
request**. The team reviews every request and confirms with the customer. There is also a small **shop** for RIFTORA
merchandise, sold as **order requests only**: online payment code exists but is **switched off and deferred** (see "Shop payments (deferred)"). Experiences are never paid for online.

> Previously "Sunset Quests". All customer-facing branding is now RIFTORA.

## Status

| Area | State |
| --- | --- |
| Public website (10 pages, shop, reviews, forms) | Built. Public flows re-tested in a browser after the dashboard work |
| Database: staff roles, experiences, bookings, review moderation, RLS (migration 2) | Written and tested on a local Postgres (44 checks). **Not yet applied to your Supabase project** |
| Database: CMS workflow, availability + capacity, enquiry CRM, change log, reporting, storage bucket (migration 3) | Written and tested on a local Postgres (82 checks, run twice to confirm it is re-runnable). **Not yet applied to your Supabase project** |
| Functions `enquiry`, `booking-request`, `testimonial` (validation, rate limits, emails, availability check) | Written; logic tested with mocks (26 tests). **Not yet deployed or tried against real Supabase / Resend** |
| Team dashboard at `/admin` (sidebar shell, role dashboards, bookings, enquiries CRM, experience CMS with uploads, availability, customers, reviews, reports, team, settings) | Built. Exercised in a browser against a **model** of the database rules (a stand-in). **Not yet tried against your real Supabase or Storage** |
| Shop: product management, orders, M-Pesa (Daraja STK Push) and card (Stripe Checkout) payments (migration 4, functions `shop-checkout`, `shop-order-status`, `mpesa-callback`, `stripe-webhook`) | Written. Database rules tested on a local Postgres (56 checks), function logic tested with fakes (20 tests), screens exercised in a browser against stand-ins. **Never run against the real Daraja, Stripe or your Supabase project. You must supply your own accounts and keys (see "Shop payments")** |
| Trip operations: departures, capacity, manifests, guides, itineraries, checklists, operations dashboard (migration 5, `/admin?tab=operations`) | Written. Database rules tested on a local Postgres (140 checks, plus a real two-session concurrency test). UI exercised in a browser against a **model** of the rules (61 checks). **Not yet applied to your Supabase project** |
| Staff invitations by email (`staff-invite` function, Team page) | Written; handler logic tested with mocks (27 tests). **Needs deploying, Supabase Auth email set up and a redirect URL allowed; real invite delivery has not been tried** |
| Booking and departure emails (`booking-notify`, `departure-notify`), persistent notifications | Written and tested the same way. **Not tried against real Resend** |
| Booking payments | Not part of this work. Experiences are still enquiry / booking-request only; no revenue figures are shown |

The site only offers booking requests for an experience whose `bookingMode` is `booking` or `both`. Every experience is
currently `enquiry`, so the booking form is not visible to visitors until the owner decides which experiences are open
for booking.

## Technology

React 19, Vite, Tailwind CSS 4, Motion, Supabase (Postgres + Edge Functions), Resend for email. JavaScript/JSX.
Routing is a small History-API router in `src/lib/router.jsx` (no extra dependency).

## Pages

`/` Home · `/experiences` (filter with `?category=`) · `/campaigns` · `/shop` · `/cart` · `/about` · `/how-it-works` ·
`/faq` · `/reviews` · `/plan` (enquiry or booking request) · any other path shows a 404 page.

## Project structure

```
riftora/                 the website
  public/brand/          logo, favicons, share image (see public/brand/README.md)
  public/posters/        campaign posters       public/shop/   merchandise photos
  src/data/              brand, categories, experiences, posters, products, FAQs
  src/components/        sections and UI (admin/ = dashboard pages, admin/shell/ = sidebar + topbar)    src/pages/   one file per route
  src/lib/               router, staff auth, contexts, validation, Supabase client, API helper
supabase/
  migrations/            database migrations (run in order)
  functions/             Edge Functions: enquiry, booking-request, testimonial (+ _shared/)
  tests/                 database rules (SQL) and function logic tests
```

## Install and run

Requires Node 20+.

```bash
cd riftora
npm install
cp .env.example .env.local     # then fill in the two Supabase values
npm run dev                    # http://localhost:5173
npm run lint
npm run build                  # output in riftora/dist
```

## Environment variables

Website (`riftora/.env.local`) — public values only; anything `VITE_` is visible to every visitor:

| Variable | Purpose |
| --- | --- |
| `VITE_SUPABASE_URL` | Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Supabase public (anon / publishable) key. Never the service-role key |
| `VITE_SITE_URL` | Optional. Live site address, no trailing slash, so the social-share image URL is absolute |

If the Supabase variables are missing the site still loads; forms and reviews show a friendly "not connected" message.

Edge Function secrets (set in Supabase, never in the website):

| Secret | Required | Purpose |
| --- | --- | --- |
| `RESEND_API_KEY` | for email | Resend API key |
| `EMAIL_FROM` | for email | Sender on a domain verified in Resend, e.g. `RIFTORA <enquiries@your-domain>`. No default |
| `NOTIFY_EMAIL` | for team email | Who is notified of new enquiries, booking requests and reviews (comma-separate several). No default |
| `EMAIL_REPLY_TO` | optional | Reply-to address on the customer acknowledgement emails |
| `ALLOWED_ORIGINS` | recommended | Comma-separated site origins allowed by CORS, e.g. `https://your-domain`. Unset = any origin |
| `BUSINESS_TIMEZONE` | optional | IANA zone used for "today" when checking dates. Default `Africa/Nairobi` |
| `SITE_URL` | for staff invitations | Public site address, no trailing slash. Invitations redirect to `<SITE_URL>/admin` (that URL must also be in Supabase's Auth redirect allow-list) |
| `SHOP_PAYMENTS_ENABLED` | **leave unset** | Master switch for the deferred shop payment code. Only the exact value `true` activates it |
| `RATE_LIMIT_SALT` | optional | Random string mixed into the hashed email/IP rate-limit keys |

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are provided to Edge Functions automatically. Without `RESEND_API_KEY` +
`EMAIL_FROM`, requests are still saved but no email is sent.

## Supabase setup

```bash
supabase link --project-ref <your-project-ref>
supabase db push                                   # applies supabase/migrations (adds tables; deletes nothing)
supabase secrets set RESEND_API_KEY=... EMAIL_FROM="RIFTORA <...>" NOTIFY_EMAIL=... ALLOWED_ORIGINS=https://your-domain
supabase functions deploy enquiry booking-request testimonial
```

Back up first (Dashboard → Database → Backups) because the second migration **revokes public INSERT** on `enquiries`
and `testimonials`: after it is applied, only the deployed functions can write to them. Deploy the functions in the same
sitting, otherwise the live forms stop working. Never re-run the first migration after the second (it would re-grant
public INSERT); `supabase db push` tracks what has been applied.

### Create the first owner
The API can never create an owner. After you create your own user (Dashboard → Authentication → Users), run once in
the SQL editor, with your own user id:

```sql
insert into public.staff_profiles (user_id, role, display_name)
values ('<your-auth-user-id>', 'owner', 'Your name');
```

Staff are added the same way with `role = 'staff'` and the permission flags you want (`can_manage_bookings`,
`can_manage_enquiries`, `can_manage_experiences`). The database refuses to remove or demote the last active owner.
Only an owner can approve reviews.

### Turn on booking requests for an experience
Booking is off everywhere by default. To open one, add a row (the `id` is the experience slug) and set only what you
have decided. Nothing is invented: leave price and dates empty if they are not fixed.

```sql
insert into public.experiences (id, booking_mode, available_from, available_to, min_group_size, max_group_size)
values ('reef-discovery', 'both', '2027-01-01', '2027-03-31', 2, 8)
on conflict (id) do update set booking_mode = excluded.booking_mode;
```

`booking_mode` is `enquiry`, `booking` or `both`; `is_active = false` hides an experience. Prices need a currency.

### The team dashboard (`/admin`)
Sign in with a Supabase Auth email + password. One app serves every role. Menu items and pages appear from your
`staff_profiles` row, but **the database enforces every read and write** (RLS, column grants, triggers); hiding a menu
item is only a convenience.

| Page | Who sees it |
| --- | --- |
| Overview (owner, booking-desk or enquiry-desk dashboard, chosen from your permissions) | every team member with at least one permission |
| Bookings | owner, or `can_manage_bookings` |
| Enquiries (claim, assign, notes, follow-ups) | owner, or `can_manage_enquiries` |
| Experiences (create, edit, preview, workflow, poster and gallery upload) | owner, or `can_manage_experiences` |
| Availability (calendar and list) | edit: `can_manage_experiences`; view: also `can_manage_bookings` |
| Customers | `can_manage_bookings` or `can_manage_enquiries` (counts only cover the areas you can access) |
| Shop (products: add, edit, publish, archive, image upload; orders: payment details, fulfilment, notes) | owner, or `can_manage_shop` |
| Reviews & Testimonials | owner only |
| Reports & Analytics | `can_manage_bookings` or `can_manage_enquiries` |
| Team Management (permissions, deactivate, add staff, change log) | owner only |
| Settings (own display name) | everyone |

A staff account with no permissions sees an "Access restricted" screen and no data. Nobody can change their own
permissions (the database refuses it).

**Experience workflow:** draft → review → published → unpublished / archived. Anyone with experience access can
create, edit and submit for review; **only an owner can publish, unpublish or archive** (enforced by a trigger). Drafts,
unpublished and archived experiences are never shown publicly. Nothing is deleted. The 6 built-in experiences keep
showing from the site's own content until an owner opens one and chooses *Bring into dashboard*; after that it is
managed like any other, and unpublishing it hides it from the site.

**Availability:** open dates per experience, with an optional capacity. A booking can only be confirmed if the date is
open and its confirmed guests stay within capacity (checked by a database trigger, so two people confirming at once
cannot overbook). Capacity cannot be lowered below guests already confirmed, and a date with confirmed bookings cannot be
closed or removed. The public booking form only offers dates that are open and have room; if an experience has no
scheduled dates, the form keeps its free date picker.

**Images:** the bucket `experience-media` (public read, 5 MB, JPG/PNG/WebP) is created by migration 3. Only staff with
experience access can upload, replace or remove files under `experiences/`. The browser resizes images to 1800 px and
converts them to WebP before upload. Replaced files are deleted after the experience is saved; files uploaded and then
abandoned are deleted when you cancel (a closed tab can leave an orphan; they are harmless and can be cleared in
Storage).

Set up: in Supabase → Authentication, **turn off "Allow new users to sign up"** (staff are invited, never self-registered)
and create staff accounts with Invite. Passwords are reset in Supabase. The page is `noindex` and listed in `robots.txt`.

Known limits: confirming a booking does **not** email the customer yet (the dashboard says so); notifications in the bell
are live counts of what needs attention, not stored messages or emails; the change log records experiences, bookings,
enquiries, reviews, availability and team changes but not sign-ins; the gallery cannot be reordered by drag (up/down
buttons); there is no revenue reporting yet (shop orders are listed with their payment status, but no sales totals are calculated).

### Trip operations, invitations and notifications (migration 5)

Apply `supabase/migrations/20261125090000_trip_operations_invitations_notifications.sql` after migrations 1 to 4 (it is
re-runnable). It adds:

- **Departures** (`trip_departures`) that belong to an experience, with the statuses Planning, Open for bookings,
  Fully booked, Confirmed, Preparation, In progress, Completed and Cancelled. Only valid moves are accepted by the
  database and only those are offered in the UI. "Fully booked" is automatic. Completed and cancelled departures are frozen.
- **Capacity in the database.** Confirming a booking locks its departure row and refuses the confirmation if the places
  are gone, so two people confirming at once cannot overbook. Capacity cannot be set below the confirmed travellers.
  Cancelling a confirmed booking frees its places. Bookings with no departure keep using the older per-date availability.
- **Bookings** gain `departure_id`, `special_requirements` and `customer_id`. Legacy bookings are untouched.
- **Customers** (`customers`): a stable id per email, linked to bookings and enquiries. `auth_user_id` is reserved for a
  future customer portal and is never set. There is no customer login, account or dashboard.
- **Guides** (internal or external; external guides have no dashboard access), **assignments** with history and a
  schedule-conflict warning, **itinerary items** (with a traveller-facing flag and separate internal notes),
  **checklists** (a template owners can edit, copied per departure; completers recorded by the database) and private
  **operations notes**.
- **Emergency contacts** live in `booking_traveller_details` and are returned by the manifest only to operations staff.
- **Notifications** (`notifications`) are created by database triggers (new booking, new enquiry, enquiry assignment,
  booking status change, experience submitted for review, staff invited, guide assigned, departure status change, plus
  de-duplicated "departure approaching" and "preparation outstanding" reminders). Each person reads only their own.
- **Staff invitations** (`staff_invitations`, owner-only) and `invitations_overview()`.
- A new **Operations** permission (`can_manage_operations`) for staff.

Functions (all verify the caller's JWT and then check the caller's staff profile in the database; nothing the browser
says about roles or user ids is trusted):

| Function | Who | What |
| --- | --- | --- |
| `staff-invite` | active owner | `invite`, `resend`, `cancel`. Uses `auth.admin.inviteUserByEmail`; existing accounts are linked and emailed; duplicates refused; roles are Booking, Enquiry or Operations staff or custom, never owner |
| `booking-notify` | bookings permission | emails the customer according to the status **stored in the database** (confirmed, rejected, cancelled); never a confirmation for a pending booking; sends once per status |
| `departure-notify` | operations permission | changes, cancellation or reminder emails to travellers of one departure; sent once per distinct change |
| `booking-request` (extended) | public | optional `departureId`, `specialRequirements`, emergency contact |

Setup you must do by hand (the code cannot do this for you):

1. Supabase → Authentication → URL Configuration: add `<SITE_URL>/admin` to **Redirect URLs** (invitations send people there).
2. Authentication → Email: make sure an SMTP provider is set up for production (the built-in sender is heavily
   rate-limited) and review the "Invite user" template. Invite links expire after the **Email OTP expiry** you set there
   (maximum 24 hours); the 7 days shown in the dashboard is a reminder period, so use **Resend** after the link expires.
3. Set `SITE_URL` as a function secret (also used for CORS).
4. Reminders: schedule `select public.generate_ops_reminders();` daily with `pg_cron` (or call it from a scheduled
   function). It also runs whenever an operations user opens the dashboard. It is safe to run repeatedly.
5. Deploy: `supabase functions deploy staff-invite booking-notify departure-notify booking-request`.
6. A person who accepts an invitation lands on `/admin`, chooses a password, and sees only the areas they were given.
   Someone who already has an account just signs in. An existing account counts as "accepted" once it has ever signed in.

### Shop payments: M-Pesa codes and confirmation emails (added 30 Nov 2026)

The owner asked for checkout payments to be built. The code is all in place, but **it still does nothing until you set
`SHOP_PAYMENTS_ENABLED=true` and the provider secrets**. Nothing is paid or "simulated" by the site itself.

- **Customer flow:** pick M-Pesa or card in the cart, pay, and the order page updates by itself. Under the M-Pesa waiting
  screen there is an "Already paid? Enter your M-Pesa confirmation code" box.
- **A typed code never marks an order paid on its own.** If Safaricom already reported that receipt for that order, it is
  paid. Otherwise the code is queued as a *pending claim*. Staff (Shop permission) open the order in the dashboard,
  check the code and amount against the M-Pesa statement, then press **Confirm payment** (or Reject). Confirming marks
  the order paid and emails the customer. One code can only ever be linked to one order.
- **Emails:** when an order becomes paid (M-Pesa callback, Stripe webhook, or staff confirmation) the customer gets an
  "order confirmed" email listing items, amount paid and the M-Pesa receipt, and the team address gets a notice. It is sent
  once per order. It needs the same `RESEND_API_KEY` / `EMAIL_FROM` secrets as the other emails; without them the
  order is still marked paid and no email is sent.
- **Dashboard (Shop > Orders):** items ordered, amount paid, M-Pesa receipt, payment status and any customer-entered codes.
- **Safaricom sandbox:** create an app at developer.safaricom.co.ke, then set `MPESA_ENV=sandbox`, `MPESA_CONSUMER_KEY`,
  `MPESA_CONSUMER_SECRET`, `MPESA_SHORTCODE` (sandbox 174379), `MPESA_PASSKEY` (from the Daraja "Test credentials" page)
  and `MPESA_CALLBACK_TOKEN` (any long random string). The STK push endpoint is the one in your Postman collection.
  Go-live needs your own paybill/till and Safaricom approval; that cannot be done from this code.
- **Deploy:** `supabase db push --remote`, then `supabase functions deploy order-notify` and redeploy `shop-order-status`,
  `mpesa-callback`, `stripe-webhook`.

### Shop payments (deferred)

> **Merchandise payments are deferred and switched off.** The shop takes **order requests only**. Nothing on the site
> says an order is paid. The M-Pesa and Stripe code below is kept, isolated and inactive, and its database history is
> kept. It does nothing unless the function secret `SHOP_PAYMENTS_ENABLED` is exactly `true`. With it unset (the default)
> checkout offers no payment methods, `shop-checkout` refuses payment attempts, and `mpesa-callback` / `stripe-webhook`
> answer 503. **Do not deploy those four functions or set payment secrets at this stage.**

What follows is the reference for when payments are taken up later.

### Shop payments (M-Pesa and card): reference only

The cart offers a payment method only when `SHOP_PAYMENTS_ENABLED=true` **and** the server has the matching secrets. With none set, the cart keeps the
original **order request** form (nothing is charged), so the site never pretends payments are live. No payment secret is
ever stored in the database or the browser, and prices are always recalculated on the server from the product records.

```bash
supabase secrets set SITE_URL=https://your-domain
# M-Pesa (Safaricom Daraja, "Lipa na M-Pesa Online" STK Push)
supabase secrets set MPESA_CONSUMER_KEY=... MPESA_CONSUMER_SECRET=... MPESA_SHORTCODE=... MPESA_PASSKEY=... \
  MPESA_ENV=sandbox MPESA_CALLBACK_TOKEN=<long random string>        # MPESA_ENV=production when live
# optional: MPESA_TRANSACTION_TYPE=CustomerBuyGoodsOnline (till numbers); default is CustomerPayBillOnline
# Card (Stripe Checkout, hosted by Stripe: card details never touch this site)
supabase secrets set STRIPE_SECRET_KEY=sk_... STRIPE_WEBHOOK_SECRET=whsec_...
supabase secrets set SHOP_PAYMENTS_ENABLED=true   # the master switch; leave unset while payments are deferred
supabase functions deploy shop-checkout shop-order-status mpesa-callback stripe-webhook
```

Register the callbacks with the providers:
- **Daraja:** nothing to register for STK Push: the callback URL is sent with every request:
  `https://<project-ref>.supabase.co/functions/v1/mpesa-callback?token=<MPESA_CALLBACK_TOKEN>`. Keep the token secret.
- **Stripe:** Dashboard → Developers → Webhooks → add `https://<project-ref>.supabase.co/functions/v1/stripe-webhook` for
  `checkout.session.completed`, `checkout.session.expired`, `checkout.session.async_payment_succeeded` and
  `checkout.session.async_payment_failed`; copy its signing secret into `STRIPE_WEBHOOK_SECRET`.

How it behaves:
- An order is only marked **paid** by the provider's callback/webhook (M-Pesa: result code 0, a receipt number and an
  amount covering the order; Stripe: valid signature, `paid`, matching amount and currency). Staff cannot mark an order
  paid or edit amounts; they can only change fulfilment status and the internal note.
- M-Pesa amounts are rounded **up** to whole shillings (Daraja takes no cents). Card amounts are exact.
- Stock: products with a stock number are checked when an order is started and reduced when payment is confirmed. Two
  customers can start checkout for the last item at the same moment; the second payment still goes through and stock
  stops at 0, so check paid orders against what you have. Products with blank stock are not tracked.
- Removing a product archives it (no row is ever deleted). Built-in products stay live until you bring them into the
  dashboard; archiving one hides it.
- Delivery is not priced or arranged by the site: the team confirms delivery with the customer after payment. No
  confirmation email is sent for shop orders yet; the customer sees their order reference on screen.
- Whether Stripe can charge in KES depends on the country of your Stripe account. Check this before going live.
- Refunds are done in the Daraja/Safaricom portal or the Stripe dashboard; the site does not record them.

### Working directly in the Supabase Table Editor (fallback)
In Table Editor: **bookings** (change `status` pending → confirmed / rejected / cancelled, confirmed → cancelled /
completed; the database blocks any other move and stamps who and when), **enquiries** (`status`), and **testimonials**
(set `status` to `approved` to publish a review; `approved` follows automatically).

### Verify after deploying
1. Submit an enquiry from the site: row in `enquiries`, email to `NOTIFY_EMAIL`, acknowledgement to the sender.
2. Submit a review: row in `testimonials` with `status = pending`, **not** shown on the site until you approve it.
3. With one experience set to `both`, submit a booking request: row in `bookings` as `pending` with a `RFT-` reference,
   and an email that says it is *not* a confirmation.
4. From the browser console, try inserting into `enquiries` with the anon key: it must be refused.

5. Shop (only after setting the secrets above, **in sandbox/test mode first**): complete a test M-Pesa and a test card
   payment; the order should move to `paid` in the dashboard's Shop → Orders and stock should drop. Send the callback
   with a wrong token (`403` expected).

Tests: see `supabase/tests/README.md`. If you edit `src/data/experiences.js` or `categories.js`, regenerate the
server's catalog with `node supabase/scripts/generate-catalog.mjs`.

Existing enquiries and reviews are never altered by branding changes. The first migration is kept exactly as applied;
all database changes arrive as new migration files.

## Production deploy

`npm run build`, then host `riftora/dist` on any static host. Because each page has its own URL, the host must serve
`index.html` for unknown paths: `public/_redirects` (Netlify, Cloudflare Pages) and `vercel.json` (Vercel) are included.
Set the two `VITE_SUPABASE_*` variables (and optionally `VITE_SITE_URL`) in the host's build settings.

## Branding

Palette: Deep Forest `#0F3D3A` (dominant), Golden Hour `#F4B13B`, Terracotta Clay `#E0745E`, Warm Sand `#F2E6D6`.
Tokens are in `src/index.css` (`forest-*`, `gold-*`, `clay-*`, `sand-*`). Golden Hour and Terracotta are used as fills and
accents; small text on sand uses deeper clay (`clay-700`) so it stays readable. Fonts: Fraunces (headings), Manrope (text).
The logo is dark green, so it sits on sand surfaces (navbar) or on a sand plate (footer); it is never recoloured or cropped.

## Content that needs the owner's review

- **FAQ policies** (cancellation, payment, support, inclusions) say "not yet published" on purpose; replace with real policy
  text. Items flagged `needsOwnerReview` in `src/data/faqs.js`.
- **Experience photos and itineraries** are the earlier placeholder set (stock photography, outline itineraries). They are
  labelled as outlines, but should be replaced with real Kenyan experiences, prices and availability.
- **Shop** prices come from the supplied catalogue sheets; stock, sizes, delivery and payment are not established. The
  product photos are crops of those sheets and are low resolution: swap in original photos when available.
- **Contact details, social accounts and address** are not included because none were provided.
