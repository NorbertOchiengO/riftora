/*
# RIFTORA Phase 2: staff roles, experiences, booking requests, moderation

Non-destructive: only adds tables/columns/policies and tightens access.
No existing rows are deleted. Nothing here contains credentials, emails or
sample business data.

1. New tables
- `staff_profiles`   owner / staff roles + permission flags (linked to auth.users)
- `experiences`      admin-managed commercial fields per experience (id = the
                     slug used in src/data/experiences.js). Optional: an
                     experience without a row keeps its code defaults, which
                     are enquiry-only with no price or availability.
- `bookings`         booking REQUESTS. Status workflow:
                     pending -> confirmed | rejected | cancelled
                     confirmed -> cancelled | completed
                     A request is never "confirmed" until authorised staff
                     change it (trigger-enforced). Payment columns are
                     placeholders for a later gateway; nothing writes them yet.
- `request_log`      hashed rate-limit counters, written only by Edge Functions.

2. Changed tables
- `enquiries`    + kind, items, interest_category, acknowledged. Public INSERT
                 revoked: submissions go through the `enquiry` Edge Function.
- `testimonials` + status (pending/approved/rejected), moderated_at/by.
                 `approved` is kept (the site reads it) and kept in sync.
                 Public INSERT revoked: submissions go through the
                 `testimonial` Edge Function. Only an OWNER can approve.

3. Security model
- RLS on every table. Helper functions are SECURITY DEFINER with a fixed
  search_path, executable by `authenticated` only.
- The first owner is created manually (see README, "Create the first owner").
  The API cannot create owners: only an existing owner can manage staff.
- The last active owner cannot be removed, demoted or deactivated.
*/

-- ---------------------------------------------------------------------------
-- Shared trigger helper
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.touch_updated_at()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

-- ---------------------------------------------------------------------------
-- staff_profiles + role helpers
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_profiles (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('owner', 'staff')),
  display_name text CHECK (display_name IS NULL OR char_length(display_name) <= 120),
  is_active boolean NOT NULL DEFAULT true,
  can_manage_bookings boolean NOT NULL DEFAULT false,
  can_manage_enquiries boolean NOT NULL DEFAULT false,
  can_manage_experiences boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.staff_profiles ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.is_owner()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE user_id = auth.uid() AND role = 'owner' AND is_active
  );
$$;

-- p: 'bookings' | 'enquiries' | 'experiences'. Owners hold every permission.
CREATE OR REPLACE FUNCTION public.has_permission(p text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_profiles s
    WHERE s.user_id = auth.uid() AND s.is_active
      AND (s.role = 'owner' OR CASE p
            WHEN 'bookings'    THEN s.can_manage_bookings
            WHEN 'enquiries'   THEN s.can_manage_enquiries
            WHEN 'experiences' THEN s.can_manage_experiences
            ELSE false END)
  );
$$;

REVOKE ALL ON FUNCTION public.is_owner() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.has_permission(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_owner() TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_permission(text) TO authenticated;

-- Keep at least one active owner.
CREATE OR REPLACE FUNCTION public.guard_last_owner()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  losing_owner boolean;
BEGIN
  losing_owner := OLD.role = 'owner' AND OLD.is_active AND (
    TG_OP = 'DELETE' OR NEW.role <> 'owner' OR NOT NEW.is_active
  );
  IF losing_owner AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles
    WHERE role = 'owner' AND is_active AND user_id <> OLD.user_id
  ) THEN
    RAISE EXCEPTION 'The last active owner cannot be removed, demoted or deactivated.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;

DROP TRIGGER IF EXISTS staff_guard_last_owner ON public.staff_profiles;
CREATE TRIGGER staff_guard_last_owner
  BEFORE UPDATE OR DELETE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.guard_last_owner();

DROP TRIGGER IF EXISTS staff_touch ON public.staff_profiles;
CREATE TRIGGER staff_touch BEFORE UPDATE ON public.staff_profiles
  FOR EACH ROW EXECUTE FUNCTION public.touch_updated_at();

REVOKE ALL ON public.staff_profiles FROM anon, authenticated;
GRANT SELECT ON public.staff_profiles TO authenticated;
GRANT INSERT (user_id, role, display_name, is_active, can_manage_bookings, can_manage_enquiries, can_manage_experiences)
  ON public.staff_profiles TO authenticated;
GRANT UPDATE (role, display_name, is_active, can_manage_bookings, can_manage_enquiries, can_manage_experiences)
  ON public.staff_profiles TO authenticated;
GRANT DELETE ON public.staff_profiles TO authenticated;

DROP POLICY IF EXISTS "Staff read own profile, owners read all" ON public.staff_profiles;
CREATE POLICY "Staff read own profile, owners read all"
  ON public.staff_profiles FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_owner());

DROP POLICY IF EXISTS "Owners manage staff" ON public.staff_profiles;
CREATE POLICY "Owners manage staff"
  ON public.staff_profiles FOR ALL TO authenticated
  USING (public.is_owner()) WITH CHECK (public.is_owner());

-- ---------------------------------------------------------------------------
-- experiences (admin-managed commercial fields)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.experiences (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(id) <= 80),
  title text CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 120),
  description text CHECK (description IS NULL OR char_length(description) <= 2000),
  category text CHECK (category IS NULL OR char_length(category) <= 80),
  category_slug text CHECK (category_slug IS NULL OR category_slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  booking_mode text NOT NULL DEFAULT 'enquiry' CHECK (booking_mode IN ('enquiry', 'booking', 'both')),
  is_active boolean NOT NULL DEFAULT true,
  duration_label text CHECK (duration_label IS NULL OR char_length(duration_label) <= 80),
  price_from numeric(12, 2) CHECK (price_from IS NULL OR price_from >= 0),
  price_currency text CHECK (price_currency IS NULL OR price_currency ~ '^[A-Z]{3}$'),
  price_note text CHECK (price_note IS NULL OR char_length(price_note) <= 300),
  availability_note text CHECK (availability_note IS NULL OR char_length(availability_note) <= 300),
  available_from date,
  available_to date,
  min_group_size integer CHECK (min_group_size IS NULL OR min_group_size >= 1),
  max_group_size integer CHECK (max_group_size IS NULL OR max_group_size <= 500),
  sort_order integer,
  itinerary jsonb CHECK (itinerary IS NULL OR jsonb_typeof(itinerary) = 'array'),
  gallery jsonb CHECK (gallery IS NULL OR jsonb_typeof(gallery) = 'array'),
  hero_image text CHECK (hero_image IS NULL OR hero_image ~ '^https://'),
  card_image text CHECK (card_image IS NULL OR card_image ~ '^https://'),
  updated_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  -- A price needs a currency; dates and group sizes must be coherent.
  CONSTRAINT experiences_price_currency CHECK (price_from IS NULL OR price_currency IS NOT NULL),
  CONSTRAINT experiences_date_range CHECK (available_from IS NULL OR available_to IS NULL OR available_from <= available_to),
  CONSTRAINT experiences_group_range CHECK (min_group_size IS NULL OR max_group_size IS NULL OR min_group_size <= max_group_size)
);

ALTER TABLE public.experiences ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.experiences_stamp()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS experiences_stamp ON public.experiences;
CREATE TRIGGER experiences_stamp BEFORE INSERT OR UPDATE ON public.experiences
  FOR EACH ROW EXECUTE FUNCTION public.experiences_stamp();

REVOKE ALL ON public.experiences FROM anon, authenticated;
-- Public columns only (excludes updated_by). Inactive rows must stay readable
-- so the site can hide the matching built-in experience.
GRANT SELECT (id, title, description, category, category_slug, booking_mode, is_active,
  duration_label, price_from, price_currency, price_note, availability_note,
  available_from, available_to, min_group_size, max_group_size, sort_order,
  itinerary, gallery, hero_image, card_image, updated_at)
  ON public.experiences TO anon, authenticated;
GRANT INSERT, UPDATE ON public.experiences TO authenticated;
GRANT SELECT ON public.experiences TO service_role;
GRANT DELETE ON public.experiences TO authenticated;

DROP POLICY IF EXISTS "Anyone can read experiences" ON public.experiences;
CREATE POLICY "Anyone can read experiences"
  ON public.experiences FOR SELECT TO anon, authenticated USING (true);

DROP POLICY IF EXISTS "Permitted staff add experiences" ON public.experiences;
CREATE POLICY "Permitted staff add experiences"
  ON public.experiences FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('experiences'));

DROP POLICY IF EXISTS "Permitted staff edit experiences" ON public.experiences;
CREATE POLICY "Permitted staff edit experiences"
  ON public.experiences FOR UPDATE TO authenticated
  USING (public.has_permission('experiences')) WITH CHECK (public.has_permission('experiences'));

DROP POLICY IF EXISTS "Owners delete experiences" ON public.experiences;
CREATE POLICY "Owners delete experiences"
  ON public.experiences FOR DELETE TO authenticated USING (public.is_owner());

-- ---------------------------------------------------------------------------
-- bookings (requests; payment columns are placeholders)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_booking_reference()
RETURNS text LANGUAGE plpgsql AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- no 0/O/1/I/L
  ref text;
BEGIN
  LOOP
    ref := 'RFT-';
    FOR i IN 1..6 LOOP
      ref := ref || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.bookings WHERE reference = ref);
  END LOOP;
  RETURN ref;
END $$;

CREATE TABLE IF NOT EXISTS public.bookings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference text NOT NULL UNIQUE,
  experience_id text NOT NULL,
  experience_title text NOT NULL,
  customer_name text NOT NULL CHECK (char_length(customer_name) BETWEEN 1 AND 120),
  customer_email text NOT NULL CHECK (char_length(customer_email) <= 254),
  customer_phone text NOT NULL CHECK (char_length(customer_phone) <= 30),
  preferred_date date NOT NULL,
  guests integer NOT NULL CHECK (guests BETWEEN 1 AND 500),
  message text CHECK (message IS NULL OR char_length(message) <= 4000),
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'rejected', 'cancelled', 'completed')),
  staff_note text CHECK (staff_note IS NULL OR char_length(staff_note) <= 2000),
  status_changed_at timestamptz,
  status_changed_by uuid,
  confirmed_at timestamptz,
  confirmed_by uuid,
  -- Price shown at request time, copied for the record. Not a quote.
  price_from_snapshot numeric(12, 2),
  price_currency_snapshot text,
  -- Placeholders for a future payment gateway. Nothing writes these today.
  payment_status text NOT NULL DEFAULT 'not_started'
    CHECK (payment_status IN ('not_started', 'pending', 'paid', 'refunded', 'failed')),
  payment_provider text,
  payment_reference text,
  amount_due numeric(12, 2),
  acknowledged boolean NOT NULL DEFAULT false, -- customer acknowledgement email sent
  notified boolean NOT NULL DEFAULT false,     -- business notification email sent
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bookings ALTER COLUMN reference SET DEFAULT public.generate_booking_reference();

CREATE INDEX IF NOT EXISTS bookings_status_created_idx ON public.bookings (status, created_at DESC);
CREATE INDEX IF NOT EXISTS bookings_email_idx ON public.bookings (customer_email, created_at DESC);

ALTER TABLE public.bookings ENABLE ROW LEVEL SECURITY;

-- Enforces the status workflow and freezes everything the customer submitted.
CREATE OR REPLACE FUNCTION public.bookings_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.reference <> OLD.reference
     OR NEW.experience_id <> OLD.experience_id OR NEW.experience_title <> OLD.experience_title
     OR NEW.customer_name <> OLD.customer_name OR NEW.customer_email <> OLD.customer_email
     OR NEW.customer_phone <> OLD.customer_phone OR NEW.preferred_date <> OLD.preferred_date
     OR NEW.guests <> OLD.guests OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'Customer-submitted booking details cannot be changed.';
  END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NOT (
      (OLD.status = 'pending'   AND NEW.status IN ('confirmed', 'rejected', 'cancelled')) OR
      (OLD.status = 'confirmed' AND NEW.status IN ('cancelled', 'completed'))
    ) THEN
      RAISE EXCEPTION 'Invalid booking status change: % -> %', OLD.status, NEW.status;
    END IF;
    NEW.status_changed_at := now();
    NEW.status_changed_by := auth.uid();
    IF NEW.status = 'confirmed' THEN
      NEW.confirmed_at := now();
      NEW.confirmed_by := auth.uid();
    END IF;
  END IF;

  NEW.updated_at := now();
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS bookings_guard ON public.bookings;
CREATE TRIGGER bookings_guard BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_guard();

-- Inserts only come from the booking-request Edge Function (service role).
-- A request can never start life as anything but pending.
CREATE OR REPLACE FUNCTION public.bookings_force_pending()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.status := 'pending';
  NEW.status_changed_at := NULL;
  NEW.status_changed_by := NULL;
  NEW.confirmed_at := NULL;
  NEW.confirmed_by := NULL;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS bookings_force_pending ON public.bookings;
CREATE TRIGGER bookings_force_pending BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_force_pending();

REVOKE ALL ON public.bookings FROM anon, authenticated;
GRANT SELECT ON public.bookings TO authenticated;
GRANT UPDATE (status, staff_note) ON public.bookings TO authenticated;
GRANT SELECT, INSERT ON public.bookings TO service_role;
GRANT UPDATE (notified, acknowledged) ON public.bookings TO service_role;

DROP POLICY IF EXISTS "Booking staff read bookings" ON public.bookings;
CREATE POLICY "Booking staff read bookings"
  ON public.bookings FOR SELECT TO authenticated
  USING (public.has_permission('bookings'));

DROP POLICY IF EXISTS "Booking staff update bookings" ON public.bookings;
CREATE POLICY "Booking staff update bookings"
  ON public.bookings FOR UPDATE TO authenticated
  USING (public.has_permission('bookings')) WITH CHECK (public.has_permission('bookings'));

-- ---------------------------------------------------------------------------
-- enquiries: new columns, staff access, public INSERT revoked
-- ---------------------------------------------------------------------------
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'enquiry';
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS items jsonb;
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS interest_category text;
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS acknowledged boolean NOT NULL DEFAULT false;

DO $$ BEGIN
  ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_kind_check
    CHECK (kind IN ('enquiry', 'order')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_status_check
    CHECK (status IN ('new', 'in_progress', 'replied', 'closed')) NOT VALID;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DROP POLICY IF EXISTS "Anyone can submit an enquiry" ON public.enquiries;
REVOKE INSERT ON public.enquiries FROM anon, authenticated;
REVOKE UPDATE ON public.enquiries FROM anon, authenticated;
GRANT SELECT ON public.enquiries TO authenticated;
GRANT UPDATE (status) ON public.enquiries TO authenticated;
GRANT INSERT, SELECT ON public.enquiries TO service_role;
GRANT UPDATE (status, notified, acknowledged) ON public.enquiries TO service_role;

DROP POLICY IF EXISTS "Enquiry staff read enquiries" ON public.enquiries;
CREATE POLICY "Enquiry staff read enquiries"
  ON public.enquiries FOR SELECT TO authenticated
  USING (public.has_permission('enquiries'));

DROP POLICY IF EXISTS "Enquiry staff update enquiries" ON public.enquiries;
CREATE POLICY "Enquiry staff update enquiries"
  ON public.enquiries FOR UPDATE TO authenticated
  USING (public.has_permission('enquiries')) WITH CHECK (public.has_permission('enquiries'));

-- ---------------------------------------------------------------------------
-- testimonials: moderation status, owner-only approval, public INSERT revoked
-- ---------------------------------------------------------------------------
ALTER TABLE public.testimonials ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.testimonials ADD COLUMN IF NOT EXISTS moderated_at timestamptz;
ALTER TABLE public.testimonials ADD COLUMN IF NOT EXISTS moderated_by uuid;

UPDATE public.testimonials SET status = CASE WHEN approved THEN 'approved' ELSE 'pending' END
  WHERE status IS NULL;
ALTER TABLE public.testimonials ALTER COLUMN status SET DEFAULT 'pending';
ALTER TABLE public.testimonials ALTER COLUMN status SET NOT NULL;
DO $$ BEGIN
  ALTER TABLE public.testimonials ADD CONSTRAINT testimonials_status_check
    CHECK (status IN ('pending', 'approved', 'rejected'));
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- `approved` (read by the public site) always mirrors `status`. Whoever
-- changes the moderation state is recorded. New rows always start pending.
CREATE OR REPLACE FUNCTION public.testimonials_sync()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.status := 'pending';
    NEW.approved := false;
    NEW.moderated_at := NULL;
    NEW.moderated_by := NULL;
    RETURN NEW;
  END IF;

  IF NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.approved IS DISTINCT FROM OLD.approved THEN
    NEW.status := CASE WHEN NEW.approved THEN 'approved' ELSE 'pending' END;
  END IF;
  NEW.approved := (NEW.status = 'approved');
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.moderated_at := now();
    NEW.moderated_by := auth.uid();
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS testimonials_sync ON public.testimonials;
CREATE TRIGGER testimonials_sync BEFORE INSERT OR UPDATE ON public.testimonials
  FOR EACH ROW EXECUTE FUNCTION public.testimonials_sync();

DROP POLICY IF EXISTS "Anyone can submit a testimonial" ON public.testimonials;
REVOKE ALL ON public.testimonials FROM anon, authenticated;
-- Public-safe columns only; moderation columns stay private.
GRANT SELECT (id, author_name, author_origin, experience_id, rating, title, body, photo_url, status, approved, created_at)
  ON public.testimonials TO anon, authenticated;
GRANT UPDATE (status) ON public.testimonials TO authenticated;
GRANT INSERT ON public.testimonials TO service_role;
GRANT SELECT, UPDATE (approved, status) ON public.testimonials TO service_role;

DROP POLICY IF EXISTS "Owners read all testimonials" ON public.testimonials;
CREATE POLICY "Owners read all testimonials"
  ON public.testimonials FOR SELECT TO authenticated USING (public.is_owner());

DROP POLICY IF EXISTS "Owners moderate testimonials" ON public.testimonials;
CREATE POLICY "Owners moderate testimonials"
  ON public.testimonials FOR UPDATE TO authenticated
  USING (public.is_owner()) WITH CHECK (public.is_owner());

-- ---------------------------------------------------------------------------
-- request_log: rate limiting for the Edge Functions (service role only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.request_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  scope text NOT NULL,      -- e.g. 'enquiry:email', 'booking:ip'
  key_hash text NOT NULL,   -- SHA-256 of the email/IP, never the raw value
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS request_log_lookup_idx ON public.request_log (scope, key_hash, created_at DESC);
ALTER TABLE public.request_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.request_log FROM anon, authenticated;
GRANT SELECT, INSERT, DELETE ON public.request_log TO service_role;
