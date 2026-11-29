/*
# Enquiries and testimonials tables

1. New Tables
- `enquiries`: customer booking enquiries submitted through the enquiry form.
  - `id` (uuid, primary key)
  - `name` (text, not null) — customer's full name
  - `email` (text, not null) — reply-to address
  - `phone` (text, nullable) — optional contact number
  - `experience_id` (text, nullable) — slug of the experience enquired about
  - `experience_title` (text, nullable) — human-readable experience name at time of submission
  - `preferred_date` (date, nullable) — optional preferred start date
  - `guests` (integer, nullable) — optional party size
  - `message` (text, not null) — what the customer is looking for
  - `status` (text, not null, default 'new') — organiser workflow state
  - `notified` (boolean, not null, default false) — whether the email notification was sent
  - `created_at` (timestamptz)
- `testimonials`: customer reviews shown on the landing page.
  - `id` (uuid, primary key)
  - `author_name` (text, not null)
  - `author_origin` (text, nullable) — home city/country shown with the review
  - `experience_id` (text, nullable) — slug of the reviewed experience
  - `rating` (smallint, not null) — 1 to 5 stars
  - `title` (text, not null) — short review headline
  - `body` (text, not null) — review text
  - `photo_url` (text, nullable) — traveller photo shown with the review
  - `approved` (boolean, not null, default false) — only approved reviews are public
  - `created_at` (timestamptz)

2. Security
- RLS enabled on both tables.
- `enquiries`: anon + authenticated can INSERT only (the public enquiry form).
  No public SELECT — enquiries are read by the organiser, not by visitors.
  SELECT granted to `service_role` for the notification edge function.
- `testimonials`: anon + authenticated can SELECT approved rows only;
  INSERT allowed for visitors to leave a review (stored unapproved until moderated).
  UPDATE/DELETE are not granted publicly.
- Column-level INSERT grants restrict enquiries to the fields the form submits.

3. Notes
- Single-tenant app with no sign-in, so policies target `anon, authenticated`.
- Seed data: testimonials are NOT seeded here; the concept page ships with a
  fallback dataset in code, and real submissions land in this table.
*/

CREATE TABLE IF NOT EXISTS enquiries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  experience_id text,
  experience_title text,
  preferred_date date,
  guests integer CHECK (guests IS NULL OR (guests > 0 AND guests <= 500)),
  message text NOT NULL,
  status text NOT NULL DEFAULT 'new',
  notified boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS testimonials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_name text NOT NULL,
  author_origin text,
  experience_id text,
  rating smallint NOT NULL CHECK (rating >= 1 AND rating <= 5),
  title text NOT NULL,
  body text NOT NULL,
  photo_url text,
  approved boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS enquiries_created_at_idx ON enquiries (created_at DESC);
CREATE INDEX IF NOT EXISTS testimonials_approved_idx ON testimonials (approved, created_at DESC);

ALTER TABLE enquiries ENABLE ROW LEVEL SECURITY;
ALTER TABLE testimonials ENABLE ROW LEVEL SECURITY;

GRANT INSERT (name, email, phone, experience_id, experience_title, preferred_date, guests, message) ON enquiries TO anon, authenticated;
GRANT SELECT ON enquiries TO service_role;
GRANT UPDATE (status, notified) ON enquiries TO service_role;

GRANT SELECT ON testimonials TO anon, authenticated;
GRANT INSERT (author_name, author_origin, experience_id, rating, title, body, photo_url) ON testimonials TO anon, authenticated;
GRANT UPDATE (approved) ON testimonials TO service_role;

DROP POLICY IF EXISTS "Anyone can submit an enquiry" ON enquiries;
CREATE POLICY "Anyone can submit an enquiry"
ON enquiries FOR INSERT
TO anon, authenticated
WITH CHECK (
  name IS NOT NULL
  AND email IS NOT NULL
  AND message IS NOT NULL
  AND (guests IS NULL OR guests > 0)
);

DROP POLICY IF EXISTS "Anyone can read approved testimonials" ON testimonials;
CREATE POLICY "Anyone can read approved testimonials"
ON testimonials FOR SELECT
TO anon, authenticated
USING (approved = true);

DROP POLICY IF EXISTS "Anyone can submit a testimonial" ON testimonials;
CREATE POLICY "Anyone can submit a testimonial"
ON testimonials FOR INSERT
TO anon, authenticated
WITH CHECK (
  author_name IS NOT NULL
  AND rating >= 1 AND rating <= 5
  AND title IS NOT NULL
  AND body IS NOT NULL
  AND approved = false
);
