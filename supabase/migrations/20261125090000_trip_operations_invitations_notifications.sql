/*
# RIFTORA: trip operations, staff invitations, persistent notifications

Adds, without deleting or rewriting existing data:
1. Permission `can_manage_operations` (owners hold every permission).
2. customers: a stable identifier per customer email (future portal ready; no
   customer authentication is built here). Existing bookings/enquiries are
   linked by backfill.
3. guides (internal or external; external guides get no dashboard access) and
   departure_assignments (leader / guide / support, with history).
4. trip_departures: a scheduled run of an experience with its own capacity.
   Bookings may reference one (bookings.departure_id); legacy bookings with no
   departure keep working through the existing per-date availability rules.
   Capacity is enforced in the database with row locks.
5. departure_ops_notes, booking_traveller_details (emergency contacts): readable
   only with the operations permission.
6. departure_itinerary_items, checklist_template_items, departure_tasks.
7. notifications (per user, de-duplicated) and the triggers that create them.
8. staff_invitations (written only by the staff-invite Edge Function).
9. booking_emails: record of customer emails sent per booking.

Payments are NOT touched: the shop stays order-request only.
*/

-- ---------------------------------------------------------------------------
-- Permission
-- ---------------------------------------------------------------------------
ALTER TABLE public.staff_profiles ADD COLUMN IF NOT EXISTS can_manage_operations boolean NOT NULL DEFAULT false;
GRANT INSERT (can_manage_operations) ON public.staff_profiles TO authenticated;
GRANT UPDATE (can_manage_operations) ON public.staff_profiles TO authenticated;
-- The staff-invite function (service role, after verifying the caller is an owner) creates profiles.
GRANT SELECT, INSERT, UPDATE ON public.staff_profiles TO service_role;

CREATE OR REPLACE FUNCTION public.has_permission(p text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.staff_profiles s
    WHERE s.user_id = auth.uid() AND s.is_active
      AND (s.role = 'owner' OR CASE p
            WHEN 'bookings'    THEN s.can_manage_bookings
            WHEN 'enquiries'   THEN s.can_manage_enquiries
            WHEN 'experiences' THEN s.can_manage_experiences
            WHEN 'shop'        THEN s.can_manage_shop
            WHEN 'operations'  THEN s.can_manage_operations
            ELSE false END)
  );
$$;

CREATE OR REPLACE FUNCTION public.audit_staff() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit('team.added', 'team', NEW.user_id::text, 'Added ' || coalesce(NEW.display_name, 'a team member') || ' as ' || NEW.role);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.log_audit('team.removed', 'team', OLD.user_id::text, 'Removed ' || coalesce(OLD.display_name, 'a team member'));
  ELSIF (NEW.role, NEW.is_active, NEW.can_manage_bookings, NEW.can_manage_enquiries, NEW.can_manage_experiences, NEW.can_manage_shop, NEW.can_manage_operations)
        IS DISTINCT FROM (OLD.role, OLD.is_active, OLD.can_manage_bookings, OLD.can_manage_enquiries, OLD.can_manage_experiences, OLD.can_manage_shop, OLD.can_manage_operations) THEN
    PERFORM public.log_audit('team.permissions', 'team', NEW.user_id::text, 'Changed access for ' || coalesce(NEW.display_name, 'a team member'),
      jsonb_build_object('role', NEW.role, 'active', NEW.is_active, 'bookings', NEW.can_manage_bookings, 'enquiries', NEW.can_manage_enquiries,
        'experiences', NEW.can_manage_experiences, 'shop', NEW.can_manage_shop, 'operations', NEW.can_manage_operations));
  END IF;
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- customers (stable identity for a future portal; no customer login exists)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.customers (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email_key    text NOT NULL UNIQUE CHECK (email_key = lower(email_key)),
  full_name    text,
  phone        text,
  auth_user_id uuid UNIQUE,            -- reserved for a future customer portal; never set today
  created_at   timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.customers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customers FROM anon, authenticated;
GRANT SELECT ON public.customers TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.customers TO service_role;
DROP POLICY IF EXISTS "Customer-facing staff read customers" ON public.customers;
CREATE POLICY "Customer-facing staff read customers" ON public.customers FOR SELECT TO authenticated
  USING (public.has_permission('bookings') OR public.has_permission('enquiries') OR public.has_permission('operations'));

ALTER TABLE public.bookings  ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id);
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS customer_id uuid REFERENCES public.customers(id);
CREATE INDEX IF NOT EXISTS bookings_customer_idx ON public.bookings (customer_id);
CREATE INDEX IF NOT EXISTS enquiries_customer_idx ON public.enquiries (customer_id);

CREATE OR REPLACE FUNCTION public.link_customer() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cid uuid; em text; nm text; ph text;
BEGIN
  IF TG_TABLE_NAME = 'bookings' THEN em := NEW.customer_email; nm := NEW.customer_name; ph := NEW.customer_phone;
  ELSE em := NEW.email; nm := NEW.name; ph := NEW.phone; END IF;
  IF em IS NULL OR btrim(em) = '' THEN RETURN NEW; END IF;
  INSERT INTO public.customers (email_key, full_name, phone) VALUES (lower(btrim(em)), nm, ph)
    ON CONFLICT (email_key) DO UPDATE SET full_name = coalesce(public.customers.full_name, EXCLUDED.full_name), phone = coalesce(public.customers.phone, EXCLUDED.phone)
    RETURNING id INTO cid;
  NEW.customer_id := cid;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS bookings_link_customer ON public.bookings;
CREATE TRIGGER bookings_link_customer BEFORE INSERT ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.link_customer();
DROP TRIGGER IF EXISTS enquiries_link_customer ON public.enquiries;
CREATE TRIGGER enquiries_link_customer BEFORE INSERT ON public.enquiries FOR EACH ROW EXECUTE FUNCTION public.link_customer();

-- Backfill existing records (idempotent).
INSERT INTO public.customers (email_key, full_name, phone)
  SELECT DISTINCT ON (lower(btrim(e))) lower(btrim(e)), n, p FROM (
    SELECT customer_email AS e, customer_name AS n, customer_phone AS p, created_at FROM public.bookings
    UNION ALL SELECT email, name, phone, created_at FROM public.enquiries) x
  WHERE e IS NOT NULL AND btrim(e) <> '' ORDER BY lower(btrim(e)), created_at DESC
  ON CONFLICT (email_key) DO NOTHING;
UPDATE public.bookings b SET customer_id = c.id FROM public.customers c WHERE b.customer_id IS NULL AND c.email_key = lower(btrim(b.customer_email));
UPDATE public.enquiries q SET customer_id = c.id FROM public.customers c WHERE q.customer_id IS NULL AND c.email_key = lower(btrim(q.email));

-- ---------------------------------------------------------------------------
-- guides (internal staff or external contractors; no dashboard access implied)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.guides (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind           text NOT NULL DEFAULT 'external' CHECK (kind IN ('internal', 'external')),
  staff_user_id  uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  full_name      text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120),
  phone          text CHECK (phone IS NULL OR char_length(phone) <= 30),
  email          text CHECK (email IS NULL OR char_length(email) <= 254),
  certifications text CHECK (certifications IS NULL OR char_length(certifications) <= 500),
  notes          text CHECK (notes IS NULL OR char_length(notes) <= 2000),
  is_active      boolean NOT NULL DEFAULT true,
  created_by     uuid,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  CHECK (kind = 'internal' OR staff_user_id IS NULL)
);
CREATE UNIQUE INDEX IF NOT EXISTS guides_staff_user_uidx ON public.guides (staff_user_id) WHERE staff_user_id IS NOT NULL;
ALTER TABLE public.guides ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.guides FROM anon, authenticated;
GRANT SELECT ON public.guides TO authenticated;
GRANT INSERT (id, kind, staff_user_id, full_name, phone, email, certifications, notes, is_active) ON public.guides TO authenticated;
GRANT UPDATE (kind, staff_user_id, full_name, phone, email, certifications, notes, is_active) ON public.guides TO authenticated;
DROP POLICY IF EXISTS "Operations staff read guides" ON public.guides;
CREATE POLICY "Operations staff read guides" ON public.guides FOR SELECT TO authenticated USING (public.has_permission('operations'));
DROP POLICY IF EXISTS "Owners add guides" ON public.guides;
CREATE POLICY "Owners add guides" ON public.guides FOR INSERT TO authenticated WITH CHECK (public.is_owner());
DROP POLICY IF EXISTS "Owners edit guides" ON public.guides;
CREATE POLICY "Owners edit guides" ON public.guides FOR UPDATE TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

CREATE OR REPLACE FUNCTION public.guides_stamp() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid(); END IF;
  IF NEW.kind = 'internal' AND NEW.staff_user_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.staff_profiles WHERE user_id = NEW.staff_user_id) THEN
    RAISE EXCEPTION 'That person is not a team member.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS guides_stamp ON public.guides;
CREATE TRIGGER guides_stamp BEFORE INSERT OR UPDATE ON public.guides FOR EACH ROW EXECUTE FUNCTION public.guides_stamp();

-- ---------------------------------------------------------------------------
-- trip_departures
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.trip_departures (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id      text NOT NULL CHECK (experience_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(experience_id) <= 80),
  experience_title   text NOT NULL CHECK (char_length(btrim(experience_title)) BETWEEN 1 AND 160),
  activity_category  text CHECK (activity_category IS NULL OR activity_category ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  name               text CHECK (name IS NULL OR char_length(name) <= 120),
  departure_date     date NOT NULL,
  return_date        date,
  departure_location text CHECK (departure_location IS NULL OR char_length(departure_location) <= 200),
  meeting_point      text CHECK (meeting_point IS NULL OR char_length(meeting_point) <= 300),
  meeting_time       time,
  capacity           integer NOT NULL CHECK (capacity BETWEEN 1 AND 5000),
  status             text NOT NULL DEFAULT 'planning'
    CHECK (status IN ('planning', 'open', 'fully_booked', 'confirmed', 'preparation', 'in_progress', 'completed', 'cancelled')),
  public_notes       text CHECK (public_notes IS NULL OR char_length(public_notes) <= 1000),  -- may be shown to travellers later
  cancelled_reason   text CHECK (cancelled_reason IS NULL OR char_length(cancelled_reason) <= 500),
  follow_up_done_at  timestamptz,
  created_by         uuid,
  updated_by         uuid,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  CHECK (return_date IS NULL OR return_date >= departure_date)
);
CREATE INDEX IF NOT EXISTS trip_departures_date_idx ON public.trip_departures (departure_date, status);
CREATE INDEX IF NOT EXISTS trip_departures_experience_idx ON public.trip_departures (experience_id, departure_date);

-- Private operational notes live in their own table so booking staff cannot read them.
CREATE TABLE IF NOT EXISTS public.departure_ops_notes (
  departure_id uuid PRIMARY KEY REFERENCES public.trip_departures(id),
  notes        text CHECK (notes IS NULL OR char_length(notes) <= 4000),
  updated_by   uuid,
  updated_at   timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS departure_id uuid REFERENCES public.trip_departures(id);
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS special_requirements text CHECK (special_requirements IS NULL OR char_length(special_requirements) <= 1000);
CREATE INDEX IF NOT EXISTS bookings_departure_idx ON public.bookings (departure_id, status);

-- Departure rules: valid status moves, capacity floor, final states.
CREATE OR REPLACE FUNCTION public.trip_departures_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE used integer; ok boolean;
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  IF TG_OP = 'INSERT' THEN
    NEW.created_by := auth.uid();
    IF NEW.status NOT IN ('planning', 'open') THEN RAISE EXCEPTION 'A new departure starts as Planning or Open for bookings.'; END IF;
    IF NEW.departure_date < current_date - 1 THEN RAISE EXCEPTION 'A departure cannot be created in the past.'; END IF;
    RETURN NEW;
  END IF;
  IF NEW.id <> OLD.id OR NEW.experience_id <> OLD.experience_id THEN RAISE EXCEPTION 'A departure cannot be moved to another experience.'; END IF;
  IF OLD.status IN ('completed', 'cancelled') THEN RAISE EXCEPTION 'A % departure can no longer be changed.', OLD.status; END IF;
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    ok := CASE OLD.status
      WHEN 'planning'     THEN NEW.status IN ('open', 'confirmed', 'cancelled')
      WHEN 'open'         THEN NEW.status IN ('planning', 'fully_booked', 'confirmed', 'cancelled')
      WHEN 'fully_booked' THEN NEW.status IN ('open', 'confirmed', 'cancelled')
      WHEN 'confirmed'    THEN NEW.status IN ('open', 'preparation', 'cancelled')
      WHEN 'preparation'  THEN NEW.status IN ('confirmed', 'in_progress', 'cancelled')
      WHEN 'in_progress'  THEN NEW.status IN ('completed')
      ELSE false END;
    IF NOT ok THEN RAISE EXCEPTION 'Invalid departure status change: % -> %', OLD.status, NEW.status; END IF;
    IF NEW.status = 'in_progress' AND NEW.departure_date > current_date THEN RAISE EXCEPTION 'A departure cannot start before its departure date.'; END IF;
    IF NEW.status = 'completed' AND NEW.departure_date > current_date THEN RAISE EXCEPTION 'A departure cannot be completed before its departure date.'; END IF;
    IF NEW.status = 'cancelled' THEN NEW.cancelled_reason := coalesce(NEW.cancelled_reason, 'No reason recorded'); END IF;
  END IF;
  -- Capacity may never fall below the places already confirmed.
  SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings WHERE departure_id = NEW.id AND status = 'confirmed';
  IF NEW.capacity < used THEN RAISE EXCEPTION 'Capacity cannot be below the % travellers already confirmed.', used; END IF;
  IF NEW.status IN ('open', 'confirmed', 'preparation') AND used >= NEW.capacity AND NEW.status = 'open' THEN NEW.status := 'fully_booked'; END IF;
  IF NEW.status = 'fully_booked' AND used < NEW.capacity AND OLD.status = 'fully_booked' AND NEW.capacity <> OLD.capacity THEN NEW.status := 'open'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS trip_departures_guard ON public.trip_departures;
CREATE TRIGGER trip_departures_guard BEFORE INSERT OR UPDATE ON public.trip_departures FOR EACH ROW EXECUTE FUNCTION public.trip_departures_guard();

-- A rescheduled departure carries its (pending/confirmed) bookings with it.
CREATE OR REPLACE FUNCTION public.trip_departures_after() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.departure_date IS DISTINCT FROM OLD.departure_date THEN
    PERFORM set_config('rift.resched', '1', true);
    UPDATE public.bookings SET preferred_date = NEW.departure_date WHERE departure_id = NEW.id AND status IN ('pending', 'confirmed');
    PERFORM set_config('rift.resched', '', true);
  END IF;
  -- Finishing a departure completes its confirmed bookings (post-trip follow-up can start).
  IF NEW.status = 'completed' AND OLD.status IS DISTINCT FROM 'completed' THEN
    UPDATE public.bookings SET status = 'completed' WHERE departure_id = NEW.id AND status = 'confirmed';
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS trip_departures_after ON public.trip_departures;
CREATE TRIGGER trip_departures_after AFTER UPDATE ON public.trip_departures FOR EACH ROW EXECUTE FUNCTION public.trip_departures_after();

ALTER TABLE public.trip_departures ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.departure_ops_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trip_departures, public.departure_ops_notes FROM anon, authenticated;
-- Booking staff may see departures (without private notes) so they can process requests.
GRANT SELECT ON public.trip_departures TO authenticated;
GRANT INSERT (id, experience_id, experience_title, activity_category, name, departure_date, return_date, departure_location, meeting_point, meeting_time, capacity, status, public_notes)
  ON public.trip_departures TO authenticated;
GRANT UPDATE (experience_title, activity_category, name, departure_date, return_date, departure_location, meeting_point, meeting_time, capacity, status, public_notes, cancelled_reason, follow_up_done_at)
  ON public.trip_departures TO authenticated;
GRANT SELECT ON public.trip_departures TO service_role;
GRANT SELECT, INSERT, UPDATE ON public.departure_ops_notes TO authenticated;
GRANT SELECT ON public.departure_ops_notes TO service_role;
DROP POLICY IF EXISTS "Staff read departures" ON public.trip_departures;
CREATE POLICY "Staff read departures" ON public.trip_departures FOR SELECT TO authenticated
  USING (public.has_permission('operations') OR public.has_permission('bookings'));
DROP POLICY IF EXISTS "Operations staff add departures" ON public.trip_departures;
CREATE POLICY "Operations staff add departures" ON public.trip_departures FOR INSERT TO authenticated WITH CHECK (public.has_permission('operations'));
DROP POLICY IF EXISTS "Operations staff edit departures" ON public.trip_departures;
CREATE POLICY "Operations staff edit departures" ON public.trip_departures FOR UPDATE TO authenticated
  USING (public.has_permission('operations')) WITH CHECK (public.has_permission('operations'));
DROP POLICY IF EXISTS "Operations staff manage private notes" ON public.departure_ops_notes;
CREATE POLICY "Operations staff manage private notes" ON public.departure_ops_notes FOR ALL TO authenticated
  USING (public.has_permission('operations')) WITH CHECK (public.has_permission('operations'));
-- No DELETE grant anywhere: a departure is cancelled, never deleted.

-- ---------------------------------------------------------------------------
-- departure assignments (leader / guide / support) with history
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departure_assignments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  departure_id uuid NOT NULL REFERENCES public.trip_departures(id),
  guide_id     uuid NOT NULL REFERENCES public.guides(id),
  role         text NOT NULL DEFAULT 'guide' CHECK (role IN ('leader', 'guide', 'support')),
  note         text CHECK (note IS NULL OR char_length(note) <= 500),
  assigned_by  uuid,
  assigned_at  timestamptz NOT NULL DEFAULT now(),
  removed_at   timestamptz,
  removed_by   uuid
);
CREATE UNIQUE INDEX IF NOT EXISTS assignments_one_active_guide ON public.departure_assignments (departure_id, guide_id) WHERE removed_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS assignments_one_active_leader ON public.departure_assignments (departure_id) WHERE role = 'leader' AND removed_at IS NULL;

CREATE OR REPLACE FUNCTION public.assignments_guard() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.trip_departures%ROWTYPE; g public.guides%ROWTYPE;
BEGIN
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id;
    IF d.status IN ('completed', 'cancelled') THEN RAISE EXCEPTION 'You cannot assign guides to a % departure.', d.status; END IF;
    SELECT * INTO g FROM public.guides WHERE id = NEW.guide_id;
    IF NOT g.is_active THEN RAISE EXCEPTION 'That guide is not active.'; END IF;
    NEW.assigned_by := auth.uid(); NEW.assigned_at := now(); NEW.removed_at := NULL; NEW.removed_by := NULL;
  ELSE
    IF NEW.departure_id <> OLD.departure_id OR NEW.guide_id <> OLD.guide_id OR NEW.role <> OLD.role THEN
      RAISE EXCEPTION 'Remove the assignment and add a new one instead.';
    END IF;
    IF OLD.removed_at IS NOT NULL THEN RAISE EXCEPTION 'A removed assignment is history and cannot be changed.'; END IF;
    IF NEW.removed_at IS NOT NULL THEN NEW.removed_at := now(); NEW.removed_by := auth.uid(); END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS assignments_guard ON public.departure_assignments;
CREATE TRIGGER assignments_guard BEFORE INSERT OR UPDATE ON public.departure_assignments FOR EACH ROW EXECUTE FUNCTION public.assignments_guard();

ALTER TABLE public.departure_assignments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.departure_assignments FROM anon, authenticated;
GRANT SELECT ON public.departure_assignments TO authenticated;
GRANT INSERT (id, departure_id, guide_id, role, note) ON public.departure_assignments TO authenticated;
GRANT UPDATE (removed_at, note) ON public.departure_assignments TO authenticated;
DROP POLICY IF EXISTS "Operations staff read assignments" ON public.departure_assignments;
CREATE POLICY "Operations staff read assignments" ON public.departure_assignments FOR SELECT TO authenticated USING (public.has_permission('operations'));
DROP POLICY IF EXISTS "Operations staff assign" ON public.departure_assignments;
CREATE POLICY "Operations staff assign" ON public.departure_assignments FOR INSERT TO authenticated WITH CHECK (public.has_permission('operations'));
DROP POLICY IF EXISTS "Operations staff unassign" ON public.departure_assignments;
CREATE POLICY "Operations staff unassign" ON public.departure_assignments FOR UPDATE TO authenticated
  USING (public.has_permission('operations')) WITH CHECK (public.has_permission('operations'));

-- Warning helper: other live departures this guide is already on in a date range.
CREATE OR REPLACE FUNCTION public.guide_conflicts(p_guide uuid, p_from date, p_to date, p_exclude uuid DEFAULT NULL)
RETURNS TABLE (departure_id uuid, experience_title text, name text, departure_date date, return_date date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.experience_title, d.name, d.departure_date, d.return_date
  FROM public.departure_assignments a JOIN public.trip_departures d ON d.id = a.departure_id
  WHERE public.has_permission('operations') AND a.guide_id = p_guide AND a.removed_at IS NULL
    AND d.status NOT IN ('cancelled', 'completed') AND (p_exclude IS NULL OR d.id <> p_exclude)
    AND d.departure_date <= coalesce(p_to, p_from) AND coalesce(d.return_date, d.departure_date) >= p_from
  ORDER BY d.departure_date;
$$;
REVOKE ALL ON FUNCTION public.guide_conflicts(uuid, date, date, uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.guide_conflicts(uuid, date, date, uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- Booking <-> departure rules (replace the capacity/request triggers; the
-- legacy per-date availability branch is kept exactly for bookings with no departure)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.bookings_guard()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.reference <> OLD.reference
     OR NEW.experience_id <> OLD.experience_id OR NEW.experience_title <> OLD.experience_title
     OR NEW.customer_name <> OLD.customer_name OR NEW.customer_email <> OLD.customer_email
     OR NEW.customer_phone <> OLD.customer_phone
     OR NEW.guests <> OLD.guests OR NEW.created_at <> OLD.created_at
     OR NEW.departure_id IS DISTINCT FROM OLD.departure_id
     OR NEW.special_requirements IS DISTINCT FROM OLD.special_requirements
     OR NEW.customer_id IS DISTINCT FROM OLD.customer_id THEN
    RAISE EXCEPTION 'Customer-submitted booking details cannot be changed.';
  END IF;
  -- The date only moves when its departure is rescheduled (set by the departure trigger).
  IF NEW.preferred_date <> OLD.preferred_date AND NOT (OLD.departure_id IS NOT NULL AND coalesce(current_setting('rift.resched', true), '') = '1') THEN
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

CREATE OR REPLACE FUNCTION public.bookings_confirm_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.experience_availability%ROWTYPE; d public.trip_departures%ROWTYPE; used integer; any_dates boolean;
BEGIN
  IF NEW.status = 'confirmed' AND OLD.status IS DISTINCT FROM 'confirmed' THEN
    IF NEW.departure_id IS NOT NULL THEN
      -- Row lock: two people confirming for the same departure are serialised, so it cannot be overbooked.
      SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id FOR UPDATE;
      IF NOT FOUND THEN RAISE EXCEPTION 'That departure no longer exists.'; END IF;
      IF d.status NOT IN ('open', 'fully_booked', 'confirmed', 'preparation') THEN
        RAISE EXCEPTION 'This departure is % and cannot take confirmations.', replace(d.status, '_', ' ');
      END IF;
      SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings WHERE departure_id = NEW.departure_id AND status = 'confirmed' AND id <> NEW.id;
      IF used + NEW.guests > d.capacity THEN
        RAISE EXCEPTION 'Not enough places left on this departure (% of % already confirmed).', used, d.capacity;
      END IF;
      RETURN NEW;
    END IF;
    SELECT * INTO a FROM public.experience_availability
      WHERE experience_id = NEW.experience_id AND on_date = NEW.preferred_date FOR UPDATE;
    IF FOUND THEN
      IF NOT a.is_open THEN RAISE EXCEPTION 'That date is closed for this experience.'; END IF;
      IF a.capacity IS NOT NULL THEN
        SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings
          WHERE experience_id = NEW.experience_id AND preferred_date = NEW.preferred_date
            AND status = 'confirmed' AND id <> NEW.id;
        IF used + NEW.guests > a.capacity THEN
          RAISE EXCEPTION 'Not enough places left on that date (% of % already confirmed).', used, a.capacity;
        END IF;
      END IF;
    ELSE
      SELECT EXISTS (SELECT 1 FROM public.experience_availability WHERE experience_id = NEW.experience_id AND is_open) INTO any_dates;
      IF any_dates THEN RAISE EXCEPTION 'That date is not offered for this experience.'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION public.bookings_request_dates()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.experience_availability%ROWTYPE; d public.trip_departures%ROWTYPE; used integer; any_dates boolean;
BEGIN
  IF NEW.departure_id IS NOT NULL THEN
    SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id;
    IF NOT FOUND OR d.experience_id <> NEW.experience_id THEN RAISE EXCEPTION 'That departure is not available for this experience.'; END IF;
    IF d.status <> 'open' THEN RAISE EXCEPTION 'That departure is not open for bookings.'; END IF;
    IF d.departure_date < current_date THEN RAISE EXCEPTION 'That departure has already left.'; END IF;
    SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings WHERE departure_id = d.id AND status = 'confirmed';
    IF used + NEW.guests > d.capacity THEN RAISE EXCEPTION 'Not enough places left on that departure.'; END IF;
    NEW.preferred_date := d.departure_date;   -- the departure is the source of truth for the date
    RETURN NEW;
  END IF;
  SELECT * INTO a FROM public.experience_availability WHERE experience_id = NEW.experience_id AND on_date = NEW.preferred_date;
  IF FOUND THEN
    IF NOT a.is_open THEN RAISE EXCEPTION 'That date is closed for this experience.'; END IF;
    IF a.capacity IS NOT NULL THEN
      SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings
        WHERE experience_id = NEW.experience_id AND preferred_date = NEW.preferred_date AND status = 'confirmed';
      IF used + NEW.guests > a.capacity THEN RAISE EXCEPTION 'Not enough places left on that date.'; END IF;
    END IF;
  ELSE
    SELECT EXISTS (SELECT 1 FROM public.experience_availability WHERE experience_id = NEW.experience_id AND is_open) INTO any_dates;
    IF any_dates THEN RAISE EXCEPTION 'That date is not offered for this experience.'; END IF;
  END IF;
  RETURN NEW;
END $$;

-- Keep Open <-> Fully booked in step with confirmed travellers.
CREATE OR REPLACE FUNCTION public.bookings_departure_sync() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.trip_departures%ROWTYPE; used integer;
BEGIN
  IF NEW.departure_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id FOR UPDATE;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings WHERE departure_id = d.id AND status = 'confirmed';
  IF d.status = 'open' AND used >= d.capacity THEN
    UPDATE public.trip_departures SET status = 'fully_booked' WHERE id = d.id;
  ELSIF d.status = 'fully_booked' AND used < d.capacity THEN
    UPDATE public.trip_departures SET status = 'open' WHERE id = d.id;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS bookings_departure_sync ON public.bookings;
CREATE TRIGGER bookings_departure_sync AFTER UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.bookings_departure_sync();

GRANT INSERT (departure_id, special_requirements) ON public.bookings TO service_role;  -- table-level INSERT already granted; explicit for clarity

-- Emergency contacts: operations staff only.
CREATE TABLE IF NOT EXISTS public.booking_traveller_details (
  booking_id         uuid PRIMARY KEY REFERENCES public.bookings(id),
  emergency_name     text CHECK (emergency_name IS NULL OR char_length(emergency_name) <= 120),
  emergency_phone    text CHECK (emergency_phone IS NULL OR char_length(emergency_phone) <= 30),
  emergency_relation text CHECK (emergency_relation IS NULL OR char_length(emergency_relation) <= 60),
  created_at         timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.booking_traveller_details ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_traveller_details FROM anon, authenticated;
GRANT SELECT ON public.booking_traveller_details TO authenticated;
GRANT SELECT, INSERT ON public.booking_traveller_details TO service_role;
DROP POLICY IF EXISTS "Operations staff read emergency contacts" ON public.booking_traveller_details;
CREATE POLICY "Operations staff read emergency contacts" ON public.booking_traveller_details FOR SELECT TO authenticated USING (public.has_permission('operations'));

-- Public: departures open for requests (no private data).
CREATE OR REPLACE FUNCTION public.public_departures(p_experience text)
RETURNS TABLE (id uuid, name text, departure_date date, return_date date, meeting_point text, meeting_time time, remaining integer, public_notes text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.name, d.departure_date, d.return_date, d.meeting_point, d.meeting_time,
         (d.capacity - coalesce((SELECT sum(b.guests) FROM public.bookings b WHERE b.departure_id = d.id AND b.status = 'confirmed'), 0))::integer,
         d.public_notes
  FROM public.trip_departures d
  WHERE d.experience_id = p_experience AND d.status = 'open' AND d.departure_date >= current_date
    AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = d.experience_id AND e.status = 'published' AND e.booking_mode IN ('booking', 'both'))
    AND d.capacity > coalesce((SELECT sum(b.guests) FROM public.bookings b WHERE b.departure_id = d.id AND b.status = 'confirmed'), 0)
  ORDER BY d.departure_date LIMIT 100;
$$;
REVOKE ALL ON FUNCTION public.public_departures(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.public_departures(text) TO anon, authenticated, service_role;

-- Staff: departures with counts (no private notes). Booking staff see counts only.
CREATE OR REPLACE FUNCTION public.departures_overview(p_from date DEFAULT NULL, p_to date DEFAULT NULL, p_statuses text[] DEFAULT NULL, p_experience text DEFAULT NULL)
RETURNS TABLE (id uuid, experience_id text, experience_title text, activity_category text, name text, departure_date date, return_date date, departure_location text,
               meeting_point text, meeting_time time, capacity integer, status text, public_notes text, confirmed_guests integer, pending_guests integer, confirmed_bookings integer,
               leader_name text, guide_count integer, tasks_total integer, tasks_done integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
BEGIN
  RETURN QUERY SELECT d.id, d.experience_id, d.experience_title, d.activity_category, d.name, d.departure_date, d.return_date, d.departure_location, d.meeting_point, d.meeting_time,
    d.capacity, d.status, d.public_notes,
    coalesce((SELECT sum(b.guests) FROM public.bookings b WHERE b.departure_id = d.id AND b.status = 'confirmed'), 0)::integer,
    coalesce((SELECT sum(b.guests) FROM public.bookings b WHERE b.departure_id = d.id AND b.status = 'pending'), 0)::integer,
    (SELECT count(*) FROM public.bookings b WHERE b.departure_id = d.id AND b.status = 'confirmed')::integer,
    CASE WHEN public.has_permission('operations') THEN (SELECT g.full_name FROM public.departure_assignments a JOIN public.guides g ON g.id = a.guide_id WHERE a.departure_id = d.id AND a.role = 'leader' AND a.removed_at IS NULL) END,
    CASE WHEN public.has_permission('operations') THEN (SELECT count(*) FROM public.departure_assignments a WHERE a.departure_id = d.id AND a.removed_at IS NULL)::integer END,
    CASE WHEN public.has_permission('operations') THEN (SELECT count(*) FROM public.departure_tasks t WHERE t.departure_id = d.id)::integer END,
    CASE WHEN public.has_permission('operations') THEN (SELECT count(*) FROM public.departure_tasks t WHERE t.departure_id = d.id AND t.is_done)::integer END
  FROM public.trip_departures d
  WHERE (public.has_permission('operations') OR public.has_permission('bookings'))
    AND (p_from IS NULL OR d.departure_date >= p_from) AND (p_to IS NULL OR d.departure_date <= p_to)
    AND (p_statuses IS NULL OR d.status = ANY (p_statuses)) AND (p_experience IS NULL OR d.experience_id = p_experience)
  ORDER BY d.departure_date, d.created_at LIMIT 500;
END $$;
REVOKE ALL ON FUNCTION public.departures_overview(date, date, text[], text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.departures_overview(date, date, text[], text) TO authenticated;

-- Traveller manifest. Emergency contacts only for operations; booking staff get the rest.
CREATE OR REPLACE FUNCTION public.departure_manifest(p_departure uuid)
RETURNS TABLE (booking_id uuid, reference text, customer_name text, customer_email text, customer_phone text, guests integer, status text,
               special_requirements text, emergency_name text, emergency_phone text, emergency_relation text, created_at timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT b.id, b.reference, b.customer_name, b.customer_email, b.customer_phone, b.guests, b.status, b.special_requirements,
    CASE WHEN public.has_permission('operations') THEN t.emergency_name END,
    CASE WHEN public.has_permission('operations') THEN t.emergency_phone END,
    CASE WHEN public.has_permission('operations') THEN t.emergency_relation END,
    b.created_at
  FROM public.bookings b LEFT JOIN public.booking_traveller_details t ON t.booking_id = b.id
  WHERE b.departure_id = p_departure AND (public.has_permission('operations') OR public.has_permission('bookings'))
  ORDER BY b.customer_name LIMIT 1000;
$$;
REVOKE ALL ON FUNCTION public.departure_manifest(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.departure_manifest(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- itinerary
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.departure_itinerary_items (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  departure_id     uuid NOT NULL REFERENCES public.trip_departures(id),
  day_number       integer NOT NULL CHECK (day_number BETWEEN 1 AND 60),
  on_date          date,
  title            text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
  description      text CHECK (description IS NULL OR char_length(description) <= 2000),
  location         text CHECK (location IS NULL OR char_length(location) <= 200),
  start_time       time,
  instructions     text CHECK (instructions IS NULL OR char_length(instructions) <= 1000),  -- may be shown to travellers later
  internal_notes   text CHECK (internal_notes IS NULL OR char_length(internal_notes) <= 1000),
  customer_visible boolean NOT NULL DEFAULT true,   -- for a future customer-facing itinerary
  created_by       uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS itinerary_departure_idx ON public.departure_itinerary_items (departure_id, day_number, start_time);
CREATE OR REPLACE FUNCTION public.itinerary_stamp() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.trip_departures%ROWTYPE;
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid(); END IF;
  SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id;
  IF d.status IN ('completed', 'cancelled') THEN RAISE EXCEPTION 'The itinerary of a % departure cannot be changed.', d.status; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS itinerary_stamp ON public.departure_itinerary_items;
CREATE TRIGGER itinerary_stamp BEFORE INSERT OR UPDATE ON public.departure_itinerary_items FOR EACH ROW EXECUTE FUNCTION public.itinerary_stamp();
ALTER TABLE public.departure_itinerary_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.departure_itinerary_items FROM anon, authenticated;
GRANT SELECT, DELETE ON public.departure_itinerary_items TO authenticated;
GRANT INSERT (departure_id, day_number, on_date, title, description, location, start_time, instructions, internal_notes, customer_visible) ON public.departure_itinerary_items TO authenticated;
GRANT UPDATE (day_number, on_date, title, description, location, start_time, instructions, internal_notes, customer_visible) ON public.departure_itinerary_items TO authenticated;
DROP POLICY IF EXISTS "Operations staff manage itinerary" ON public.departure_itinerary_items;
CREATE POLICY "Operations staff manage itinerary" ON public.departure_itinerary_items FOR ALL TO authenticated
  USING (public.has_permission('operations')) WITH CHECK (public.has_permission('operations'));

-- ---------------------------------------------------------------------------
-- checklists
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.checklist_template_items (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  label             text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
  grp               text NOT NULL DEFAULT 'preparation' CHECK (grp IN ('preparation', 'safety')),
  activity_category text CHECK (activity_category IS NULL OR activity_category ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),  -- NULL = every departure
  guidance          text CHECK (guidance IS NULL OR char_length(guidance) <= 500),
  sort_order        integer NOT NULL DEFAULT 100,
  is_active         boolean NOT NULL DEFAULT true,
  created_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (label, activity_category)
);
CREATE UNIQUE INDEX IF NOT EXISTS checklist_template_generic_uidx ON public.checklist_template_items (label) WHERE activity_category IS NULL;
ALTER TABLE public.checklist_template_items ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.checklist_template_items FROM anon, authenticated;
GRANT SELECT ON public.checklist_template_items TO authenticated;
GRANT INSERT (label, grp, activity_category, guidance, sort_order, is_active) ON public.checklist_template_items TO authenticated;
GRANT UPDATE (label, grp, activity_category, guidance, sort_order, is_active) ON public.checklist_template_items TO authenticated;
DROP POLICY IF EXISTS "Operations staff read checklist templates" ON public.checklist_template_items;
CREATE POLICY "Operations staff read checklist templates" ON public.checklist_template_items FOR SELECT TO authenticated USING (public.has_permission('operations'));
DROP POLICY IF EXISTS "Owners add checklist templates" ON public.checklist_template_items;
CREATE POLICY "Owners add checklist templates" ON public.checklist_template_items FOR INSERT TO authenticated WITH CHECK (public.is_owner());
DROP POLICY IF EXISTS "Owners edit checklist templates" ON public.checklist_template_items;
CREATE POLICY "Owners edit checklist templates" ON public.checklist_template_items FOR UPDATE TO authenticated USING (public.is_owner()) WITH CHECK (public.is_owner());

-- Starter items. They are reminders to prompt planning, NOT a substitute for the
-- operator's own qualified safety procedures, risk assessments and permits. The owner can edit them.
INSERT INTO public.checklist_template_items (label, grp, activity_category, guidance, sort_order) VALUES
 ('Transport confirmed', 'preparation', NULL, NULL, 10),
 ('Accommodation confirmed', 'preparation', NULL, NULL, 20),
 ('Guide / trip leader assigned', 'preparation', NULL, NULL, 30),
 ('Traveller list reviewed', 'preparation', NULL, NULL, 40),
 ('Emergency contacts checked', 'preparation', NULL, 'Every confirmed traveller has an emergency contact on file.', 50),
 ('Equipment prepared', 'preparation', NULL, NULL, 60),
 ('Supplier arrangements confirmed', 'preparation', NULL, NULL, 70),
 ('Customer departure instructions sent', 'preparation', NULL, NULL, 80),
 ('Trip-specific risk assessment completed and reviewed by a qualified person', 'safety', NULL, 'Use your own qualified procedures; this is only a reminder.', 110),
 ('First-aid kit packed and in date; first-aider identified', 'safety', NULL, NULL, 120),
 ('Emergency plan and nearest medical facility confirmed; leader can reach emergency services', 'safety', NULL, NULL, 130),
 ('Travellers'' medical conditions and special requirements reviewed', 'safety', NULL, NULL, 140),
 ('Weather and route conditions checked before departure', 'safety', NULL, NULL, 150),
 ('Required permits / park or site authority approvals confirmed', 'safety', NULL, NULL, 160),
 ('Safety briefing planned for the start of the trip', 'safety', NULL, NULL, 170),
 ('Group size within the limits your safety procedures allow', 'safety', NULL, NULL, 180),
 ('Layered clothing, footwear and water requirements communicated to travellers', 'safety', 'mountain-trekking', NULL, 210),
 ('Altitude-sickness plan agreed (recognition, descent criteria, evacuation route)', 'safety', 'mountain-trekking', 'Agree this with a qualified mountain guide.', 220),
 ('Turn-around time and summit cut-off agreed', 'safety', 'mountain-trekking', NULL, 230),
 ('Communication device (radio / charged phone / satellite) checked', 'safety', 'mountain-trekking', NULL, 240),
 ('Helmets, headlamps and spare light sources checked for every participant', 'safety', 'caving-diving', NULL, 310),
 ('Cave / dive site conditions and access confirmed with the site authority', 'safety', 'caving-diving', NULL, 320),
 ('Participant experience and fitness screened; unsuitable participants identified', 'safety', 'caving-diving', NULL, 330),
 ('Rescue plan and surface contact person confirmed; call-out time agreed', 'safety', 'caving-diving', NULL, 340),
 ('Dive equipment inspected and certified instructors / guides confirmed', 'safety', 'caving-diving', 'Only where diving is part of the trip.', 350),
 ('Beach / water conditions, tides and swimming limits checked', 'safety', 'beach-sea', NULL, 410),
 ('Lifejackets sized and checked for every participant', 'safety', 'beach-sea', NULL, 420),
 ('Vessel / operator licence and safety equipment confirmed', 'safety', 'beach-sea', NULL, 430),
 ('Park rules, vehicle suitability and driver briefed', 'safety', 'wildlife-safari', NULL, 510),
 ('Wildlife safety briefing planned for travellers', 'safety', 'wildlife-safari', NULL, 520)
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.departure_tasks (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  departure_id     uuid NOT NULL REFERENCES public.trip_departures(id),
  template_item_id uuid REFERENCES public.checklist_template_items(id),
  label            text NOT NULL CHECK (char_length(btrim(label)) BETWEEN 1 AND 200),
  grp              text NOT NULL DEFAULT 'preparation' CHECK (grp IN ('preparation', 'safety')),
  is_done          boolean NOT NULL DEFAULT false,
  done_by          uuid,
  done_by_name     text,
  done_at          timestamptz,
  note             text CHECK (note IS NULL OR char_length(note) <= 1000),
  sort_order       integer NOT NULL DEFAULT 100,
  created_at       timestamptz NOT NULL DEFAULT now(),
  UNIQUE (departure_id, label)
);
CREATE INDEX IF NOT EXISTS departure_tasks_departure_idx ON public.departure_tasks (departure_id, is_done);
CREATE OR REPLACE FUNCTION public.departure_tasks_stamp() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who text;
BEGIN
  IF TG_OP = 'UPDATE' AND NEW.departure_id <> OLD.departure_id THEN RAISE EXCEPTION 'A task cannot move to another departure.'; END IF;
  IF TG_OP = 'INSERT' THEN NEW.is_done := false; NEW.done_by := NULL; NEW.done_by_name := NULL; NEW.done_at := NULL; END IF;
  IF TG_OP = 'UPDATE' AND NEW.is_done IS DISTINCT FROM OLD.is_done THEN
    IF NEW.is_done THEN
      SELECT display_name INTO who FROM public.staff_profiles WHERE user_id = auth.uid();
      NEW.done_by := auth.uid(); NEW.done_by_name := who; NEW.done_at := now();
    ELSE
      NEW.done_by := NULL; NEW.done_by_name := NULL; NEW.done_at := NULL;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS departure_tasks_stamp ON public.departure_tasks;
CREATE TRIGGER departure_tasks_stamp BEFORE INSERT OR UPDATE ON public.departure_tasks FOR EACH ROW EXECUTE FUNCTION public.departure_tasks_stamp();
ALTER TABLE public.departure_tasks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.departure_tasks FROM anon, authenticated;
GRANT SELECT ON public.departure_tasks TO authenticated;
GRANT INSERT (departure_id, label, grp, note, sort_order) ON public.departure_tasks TO authenticated;
GRANT UPDATE (is_done, note, label) ON public.departure_tasks TO authenticated;
DROP POLICY IF EXISTS "Operations staff read tasks" ON public.departure_tasks;
CREATE POLICY "Operations staff read tasks" ON public.departure_tasks FOR SELECT TO authenticated USING (public.has_permission('operations'));
DROP POLICY IF EXISTS "Operations staff add tasks" ON public.departure_tasks;
CREATE POLICY "Operations staff add tasks" ON public.departure_tasks FOR INSERT TO authenticated WITH CHECK (public.has_permission('operations'));
DROP POLICY IF EXISTS "Operations staff update tasks" ON public.departure_tasks;
CREATE POLICY "Operations staff update tasks" ON public.departure_tasks FOR UPDATE TO authenticated
  USING (public.has_permission('operations')) WITH CHECK (public.has_permission('operations'));

-- Copy the active template into a departure (idempotent; keeps existing tasks).
CREATE OR REPLACE FUNCTION public.init_departure_checklist(p_departure uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.trip_departures%ROWTYPE; n integer;
BEGIN
  IF NOT public.has_permission('operations') THEN RAISE EXCEPTION 'Not allowed.'; END IF;
  SELECT * INTO d FROM public.trip_departures WHERE id = p_departure;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown departure.'; END IF;
  INSERT INTO public.departure_tasks (departure_id, template_item_id, label, grp, sort_order)
    SELECT p_departure, t.id, t.label, t.grp, t.sort_order FROM public.checklist_template_items t
    WHERE t.is_active AND (t.activity_category IS NULL OR t.activity_category = d.activity_category)
    ON CONFLICT (departure_id, label) DO NOTHING;
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.init_departure_checklist(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.init_departure_checklist(uuid) TO authenticated;

-- ---------------------------------------------------------------------------
-- notifications (persistent, per user, de-duplicated)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.notifications (
  id         bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id    uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  kind       text NOT NULL,
  title      text NOT NULL CHECK (char_length(title) <= 200),
  body       text CHECK (body IS NULL OR char_length(body) <= 500),
  link       text CHECK (link IS NULL OR (char_length(link) <= 200 AND link ~ '^[a-z]+=[A-Za-z0-9_.:%-]*(&[a-z]+=[A-Za-z0-9_.:%-]*)*$')),
  dedupe_key text,
  read_at    timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS notifications_dedupe_uidx ON public.notifications (user_id, dedupe_key) WHERE dedupe_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS notifications_user_idx ON public.notifications (user_id, created_at DESC);
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT SELECT ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
DROP POLICY IF EXISTS "Users read own notifications" ON public.notifications;
CREATE POLICY "Users read own notifications" ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "Users mark own notifications read" ON public.notifications;
CREATE POLICY "Users mark own notifications read" ON public.notifications FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

-- Sets read_at to now() only (the column grant lets a client pick the value; this trigger stops back-dating or un-reading).
CREATE OR REPLACE FUNCTION public.notifications_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.read_at IS NOT NULL THEN NEW.read_at := OLD.read_at; ELSIF NEW.read_at IS NOT NULL THEN NEW.read_at := now(); END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS notifications_guard ON public.notifications;
CREATE TRIGGER notifications_guard BEFORE UPDATE ON public.notifications FOR EACH ROW EXECUTE FUNCTION public.notifications_guard();

-- Fan a notification out to every active staff member holding a permission (owners always).
CREATE OR REPLACE FUNCTION public.notify_permission(p_perm text, p_kind text, p_title text, p_body text, p_link text, p_dedupe text, p_exclude uuid DEFAULT NULL)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (user_id, kind, title, body, link, dedupe_key)
  SELECT s.user_id, p_kind, left(p_title, 200), left(p_body, 500), p_link, p_dedupe || ':' || p_perm
  FROM public.staff_profiles s
  WHERE s.is_active AND (p_exclude IS NULL OR s.user_id <> p_exclude)
    AND (s.role = 'owner' OR CASE p_perm
        WHEN 'bookings' THEN s.can_manage_bookings WHEN 'enquiries' THEN s.can_manage_enquiries
        WHEN 'experiences' THEN s.can_manage_experiences WHEN 'shop' THEN s.can_manage_shop
        WHEN 'operations' THEN s.can_manage_operations WHEN 'owner' THEN false ELSE false END)
  ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.notify_permission(text, text, text, text, text, text, uuid) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.notify_user(p_user uuid, p_kind text, p_title text, p_body text, p_link text, p_dedupe text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  INSERT INTO public.notifications (user_id, kind, title, body, link, dedupe_key)
  SELECT s.user_id, p_kind, left(p_title, 200), left(p_body, 500), p_link, p_dedupe
  FROM public.staff_profiles s WHERE s.user_id = p_user AND s.is_active
  ON CONFLICT DO NOTHING;
$$;
REVOKE ALL ON FUNCTION public.notify_user(uuid, text, text, text, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.trg_notify() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE g public.guides%ROWTYPE; d public.trip_departures%ROWTYPE; n integer;
BEGIN
  IF TG_TABLE_NAME = 'bookings' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.notify_permission('bookings', 'booking.new', 'New booking request ' || NEW.reference, NEW.customer_name || ' · ' || NEW.experience_title || ' · ' || NEW.guests || ' guest(s)', 'tab=bookings&q=' || NEW.reference, 'booking-new:' || NEW.id);
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
      PERFORM public.notify_permission('bookings', 'booking.status', 'Booking ' || NEW.reference || ' is now ' || NEW.status, NEW.customer_name || ' · ' || NEW.experience_title, 'tab=bookings&q=' || NEW.reference, 'booking-status:' || NEW.id || ':' || NEW.status, auth.uid());
    END IF;
  ELSIF TG_TABLE_NAME = 'enquiries' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.notify_permission('enquiries', 'enquiry.new', 'New enquiry from ' || NEW.name, coalesce(NEW.experience_title, NEW.interest_category, 'General enquiry'), 'tab=enquiries&q=' || replace(replace(NEW.email, '@', '%40'), '+', '%2B'), 'enquiry-new:' || NEW.id);
    ELSIF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NEW.assigned_to IS DISTINCT FROM auth.uid() THEN
      PERFORM public.notify_user(NEW.assigned_to, 'enquiry.assigned', 'An enquiry was assigned to you', NEW.name, 'tab=enquiries&q=' || replace(replace(NEW.email, '@', '%40'), '+', '%2B'), 'enquiry-assign:' || NEW.id || ':' || NEW.assigned_to);
    END IF;
  ELSIF TG_TABLE_NAME = 'experiences' THEN
    IF NEW.status = 'review' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'review') THEN
      PERFORM public.notify_permission('experiences', 'experience.review', 'Experience submitted for review', coalesce(NEW.title, NEW.id), 'tab=experiences&q=' || NEW.id, 'exp-review:' || NEW.id || ':' || extract(epoch FROM NEW.updated_at)::bigint, auth.uid());
    END IF;
  ELSIF TG_TABLE_NAME = 'staff_invitations' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.notify_permission('owner', 'staff.invited', 'Team invitation sent', NEW.full_name || ' (' || NEW.email || ')', 'tab=team', 'invite:' || NEW.id);
      INSERT INTO public.notifications (user_id, kind, title, body, link, dedupe_key)
        SELECT user_id, 'staff.invited', 'Team invitation sent', left(NEW.full_name || ' (' || NEW.email || ')', 500), 'tab=team', 'invite:' || NEW.id
        FROM public.staff_profiles WHERE role = 'owner' AND is_active AND user_id IS DISTINCT FROM NEW.invited_by ON CONFLICT DO NOTHING;
    END IF;
  ELSIF TG_TABLE_NAME = 'departure_assignments' THEN
    IF TG_OP = 'INSERT' THEN
      SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id;
      SELECT * INTO g FROM public.guides WHERE id = NEW.guide_id;
      PERFORM public.notify_permission('operations', 'departure.assignment', g.full_name || ' assigned as ' || NEW.role, d.experience_title || ' · ' || d.departure_date, 'tab=operations&d=' || d.id, 'assign:' || NEW.id, auth.uid());
      IF g.staff_user_id IS NOT NULL AND g.staff_user_id IS DISTINCT FROM auth.uid() THEN
        PERFORM public.notify_user(g.staff_user_id, 'departure.assignment', 'You were assigned as ' || NEW.role, d.experience_title || ' · ' || d.departure_date, 'tab=operations&d=' || d.id, 'assign-me:' || NEW.id);
      END IF;
    END IF;
  ELSIF TG_TABLE_NAME = 'trip_departures' THEN
    IF NEW.status IS DISTINCT FROM OLD.status THEN
      PERFORM public.notify_permission('operations', 'departure.status', NEW.experience_title || ' (' || NEW.departure_date || ') is now ' || replace(NEW.status, '_', ' '), NULL, 'tab=operations&d=' || NEW.id, 'dep-status:' || NEW.id || ':' || NEW.status, auth.uid());
      IF NEW.status = 'cancelled' THEN
        SELECT count(*) INTO n FROM public.bookings WHERE departure_id = NEW.id AND status IN ('pending', 'confirmed');
        IF n > 0 THEN
          PERFORM public.notify_permission('bookings', 'departure.cancelled', 'Departure cancelled: ' || n || ' booking(s) need contacting', NEW.experience_title || ' · ' || NEW.departure_date, 'tab=operations&d=' || NEW.id, 'dep-cancelled:' || NEW.id);
        END IF;
      END IF;
    END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS notify_bookings ON public.bookings;
CREATE TRIGGER notify_bookings AFTER INSERT OR UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.trg_notify();
DROP TRIGGER IF EXISTS notify_enquiries ON public.enquiries;
CREATE TRIGGER notify_enquiries AFTER INSERT OR UPDATE ON public.enquiries FOR EACH ROW EXECUTE FUNCTION public.trg_notify();
DROP TRIGGER IF EXISTS notify_experiences ON public.experiences;
CREATE TRIGGER notify_experiences AFTER INSERT OR UPDATE ON public.experiences FOR EACH ROW EXECUTE FUNCTION public.trg_notify();
DROP TRIGGER IF EXISTS notify_assignments ON public.departure_assignments;
CREATE TRIGGER notify_assignments AFTER INSERT ON public.departure_assignments FOR EACH ROW EXECUTE FUNCTION public.trg_notify();
DROP TRIGGER IF EXISTS notify_departures ON public.trip_departures;
CREATE TRIGGER notify_departures AFTER UPDATE ON public.trip_departures FOR EACH ROW EXECUTE FUNCTION public.trg_notify();

-- Approaching departures and outstanding preparation. Safe to call repeatedly (de-duplicated):
-- the dashboard calls it for operations users, and a scheduler may call it too.
CREATE OR REPLACE FUNCTION public.generate_ops_reminders() RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE r record; n integer := 0; wk text := to_char(current_date, 'IYYY-IW'); open_tasks integer; leader boolean;
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.has_permission('operations') THEN RETURN 0; END IF;
  FOR r IN SELECT * FROM public.trip_departures WHERE status IN ('open', 'fully_booked', 'confirmed', 'preparation') AND departure_date BETWEEN current_date AND current_date + 14 LOOP
    PERFORM public.notify_permission('operations', 'departure.approaching', r.experience_title || ' departs ' || r.departure_date, 'In ' || (r.departure_date - current_date) || ' day(s)', 'tab=operations&d=' || r.id, 'dep-approaching:' || r.id || ':' || r.departure_date);
    n := n + 1;
    SELECT count(*) INTO open_tasks FROM public.departure_tasks WHERE departure_id = r.id AND NOT is_done;
    SELECT EXISTS (SELECT 1 FROM public.departure_assignments WHERE departure_id = r.id AND role = 'leader' AND removed_at IS NULL) INTO leader;
    IF r.departure_date <= current_date + 7 AND (open_tasks > 0 OR NOT leader) THEN
      PERFORM public.notify_permission('operations', 'departure.preparation', 'Preparation outstanding: ' || r.experience_title || ' (' || r.departure_date || ')',
        CASE WHEN NOT leader THEN 'No trip leader assigned. ' ELSE '' END || open_tasks || ' task(s) not done', 'tab=operations&d=' || r.id, 'dep-prep:' || r.id || ':' || wk);
    END IF;
  END LOOP;
  RETURN n;
END $$;
REVOKE ALL ON FUNCTION public.generate_ops_reminders() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.generate_ops_reminders() TO authenticated, service_role;

-- ---------------------------------------------------------------------------
-- staff invitations (rows are written only by the staff-invite Edge Function)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.staff_invitations (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email         text NOT NULL CHECK (email = lower(email) AND char_length(email) <= 254),
  full_name     text NOT NULL CHECK (char_length(btrim(full_name)) BETWEEN 1 AND 120),
  user_id       uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  preset        text NOT NULL DEFAULT 'custom' CHECK (preset IN ('booking', 'enquiry', 'operations', 'custom')),
  can_manage_bookings    boolean NOT NULL DEFAULT false,
  can_manage_enquiries   boolean NOT NULL DEFAULT false,
  can_manage_experiences boolean NOT NULL DEFAULT false,
  can_manage_shop        boolean NOT NULL DEFAULT false,
  can_manage_operations  boolean NOT NULL DEFAULT false,
  status        text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'cancelled')),
  existing_account boolean NOT NULL DEFAULT false,
  invited_by    uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  expires_at    timestamptz NOT NULL DEFAULT now() + interval '7 days',
  last_sent_at  timestamptz,
  send_count    integer NOT NULL DEFAULT 0,
  cancelled_at  timestamptz
);
-- At most one live invitation per email.
CREATE UNIQUE INDEX IF NOT EXISTS staff_invitations_one_pending ON public.staff_invitations (email) WHERE status = 'pending';
ALTER TABLE public.staff_invitations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.staff_invitations FROM anon, authenticated;
GRANT SELECT ON public.staff_invitations TO authenticated;
GRANT SELECT, INSERT, UPDATE ON public.staff_invitations TO service_role;
DROP POLICY IF EXISTS "Owners read invitations" ON public.staff_invitations;
CREATE POLICY "Owners read invitations" ON public.staff_invitations FOR SELECT TO authenticated USING (public.is_owner());
DROP TRIGGER IF EXISTS notify_invitations ON public.staff_invitations;
CREATE TRIGGER notify_invitations AFTER INSERT ON public.staff_invitations FOR EACH ROW EXECUTE FUNCTION public.trg_notify();

-- Owner view with the live state (accepted once the person has signed in; expired when the window passed).
CREATE OR REPLACE FUNCTION public.invitations_overview()
RETURNS TABLE (id uuid, email text, full_name text, preset text, can_manage_bookings boolean, can_manage_enquiries boolean, can_manage_experiences boolean,
               can_manage_shop boolean, can_manage_operations boolean, state text, existing_account boolean, created_at timestamptz, expires_at timestamptz,
               last_sent_at timestamptz, send_count integer, invited_by_name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.email, i.full_name, i.preset, i.can_manage_bookings, i.can_manage_enquiries, i.can_manage_experiences, i.can_manage_shop, i.can_manage_operations,
    CASE WHEN i.status = 'cancelled' THEN 'cancelled'
         WHEN i.status = 'accepted' OR u.last_sign_in_at IS NOT NULL THEN 'accepted'
         WHEN i.expires_at < now() THEN 'expired' ELSE 'pending' END,
    i.existing_account, i.created_at, i.expires_at, i.last_sent_at, i.send_count, s.display_name
  FROM public.staff_invitations i
  LEFT JOIN auth.users u ON u.id = i.user_id
  LEFT JOIN public.staff_profiles s ON s.user_id = i.invited_by
  WHERE public.is_owner()
  ORDER BY i.created_at DESC LIMIT 200;
$$;
REVOKE ALL ON FUNCTION public.invitations_overview() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.invitations_overview() TO authenticated;

-- ---------------------------------------------------------------------------
-- booking emails sent (so a customer is never emailed the same thing twice)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.booking_emails (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id uuid NOT NULL REFERENCES public.bookings(id),
  kind       text NOT NULL CHECK (kind IN ('confirmed', 'rejected', 'cancelled', 'departure_changed', 'departure_cancelled', 'reminder')),
  dedupe_key text NOT NULL,
  sent_by    uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (booking_id, dedupe_key)
);
ALTER TABLE public.booking_emails ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.booking_emails FROM anon, authenticated;
GRANT SELECT ON public.booking_emails TO authenticated;
GRANT SELECT, INSERT ON public.booking_emails TO service_role;
DROP POLICY IF EXISTS "Booking staff read email log" ON public.booking_emails;
CREATE POLICY "Booking staff read email log" ON public.booking_emails FOR SELECT TO authenticated USING (public.has_permission('bookings') OR public.has_permission('operations'));

-- A failed send releases its claim so the email can be retried (the log only ever holds sent mail).
GRANT DELETE ON public.booking_emails TO service_role;

-- Used only by the staff-invite Edge Function to recognise an existing account. Service role only.
CREATE OR REPLACE FUNCTION public.auth_user_id_by_email(p_email text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, auth AS $$
  SELECT id FROM auth.users WHERE lower(email) = lower(p_email) LIMIT 1;
$$;
REVOKE ALL ON FUNCTION public.auth_user_id_by_email(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.auth_user_id_by_email(text) TO service_role;

-- ---------------------------------------------------------------------------
-- audit
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_operations() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d public.trip_departures%ROWTYPE; g public.guides%ROWTYPE;
BEGIN
  IF TG_TABLE_NAME = 'trip_departures' THEN
    IF TG_OP = 'INSERT' THEN
      PERFORM public.log_audit('departure.created', 'departure', NEW.id::text, 'Created departure ' || NEW.experience_title || ' on ' || NEW.departure_date);
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
      PERFORM public.log_audit('departure.status', 'departure', NEW.id::text, NEW.experience_title || ' (' || NEW.departure_date || '): ' || OLD.status || ' to ' || NEW.status);
    ELSIF NEW.capacity IS DISTINCT FROM OLD.capacity OR NEW.departure_date IS DISTINCT FROM OLD.departure_date OR NEW.return_date IS DISTINCT FROM OLD.return_date
          OR NEW.meeting_point IS DISTINCT FROM OLD.meeting_point OR NEW.name IS DISTINCT FROM OLD.name THEN
      PERFORM public.log_audit('departure.updated', 'departure', NEW.id::text, 'Edited departure ' || NEW.experience_title || ' (' || NEW.departure_date || ')',
        jsonb_build_object('capacity', jsonb_build_array(OLD.capacity, NEW.capacity), 'date', jsonb_build_array(OLD.departure_date, NEW.departure_date)));
    END IF;
  ELSIF TG_TABLE_NAME = 'departure_assignments' THEN
    SELECT * INTO d FROM public.trip_departures WHERE id = NEW.departure_id;
    SELECT * INTO g FROM public.guides WHERE id = NEW.guide_id;
    IF TG_OP = 'INSERT' THEN
      PERFORM public.log_audit('departure.assigned', 'departure', NEW.departure_id::text, g.full_name || ' assigned as ' || NEW.role || ' on ' || d.experience_title || ' (' || d.departure_date || ')');
    ELSIF OLD.removed_at IS NULL AND NEW.removed_at IS NOT NULL THEN
      PERFORM public.log_audit('departure.unassigned', 'departure', NEW.departure_id::text, g.full_name || ' removed as ' || NEW.role || ' from ' || d.experience_title || ' (' || d.departure_date || ')');
    END IF;
  ELSIF TG_TABLE_NAME = 'departure_tasks' THEN
    IF TG_OP = 'UPDATE' AND NEW.is_done IS DISTINCT FROM OLD.is_done THEN
      PERFORM public.log_audit('departure.task', 'departure', NEW.departure_id::text, '"' || left(NEW.label, 80) || '" marked ' || CASE WHEN NEW.is_done THEN 'done' ELSE 'not done' END);
    END IF;
  ELSIF TG_TABLE_NAME = 'guides' THEN
    IF TG_OP = 'INSERT' THEN PERFORM public.log_audit('guide.created', 'guide', NEW.id::text, 'Added guide ' || NEW.full_name || ' (' || NEW.kind || ')');
    ELSIF NEW.is_active IS DISTINCT FROM OLD.is_active THEN PERFORM public.log_audit('guide.active', 'guide', NEW.id::text, NEW.full_name || (CASE WHEN NEW.is_active THEN ' reactivated' ELSE ' deactivated' END));
    ELSE PERFORM public.log_audit('guide.updated', 'guide', NEW.id::text, 'Edited guide ' || NEW.full_name); END IF;
  ELSIF TG_TABLE_NAME = 'departure_itinerary_items' THEN
    PERFORM public.log_audit('departure.itinerary', 'departure', coalesce(NEW.departure_id, OLD.departure_id)::text, 'Itinerary ' || lower(TG_OP) || ': ' || left(coalesce(NEW.title, OLD.title), 80));
  ELSIF TG_TABLE_NAME = 'staff_invitations' THEN
    IF TG_OP = 'INSERT' THEN PERFORM public.log_audit('invitation.sent', 'team', NEW.id::text, 'Invited ' || NEW.full_name || ' (' || NEW.email || ')');
    ELSIF NEW.status IS DISTINCT FROM OLD.status THEN PERFORM public.log_audit('invitation.' || NEW.status, 'team', NEW.id::text, 'Invitation for ' || NEW.email || ' ' || NEW.status);
    ELSIF NEW.send_count IS DISTINCT FROM OLD.send_count THEN PERFORM public.log_audit('invitation.resent', 'team', NEW.id::text, 'Invitation resent to ' || NEW.email); END IF;
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_departures ON public.trip_departures;
CREATE TRIGGER audit_departures AFTER INSERT OR UPDATE ON public.trip_departures FOR EACH ROW EXECUTE FUNCTION public.audit_operations();
DROP TRIGGER IF EXISTS audit_assignments ON public.departure_assignments;
CREATE TRIGGER audit_assignments AFTER INSERT OR UPDATE ON public.departure_assignments FOR EACH ROW EXECUTE FUNCTION public.audit_operations();
DROP TRIGGER IF EXISTS audit_tasks ON public.departure_tasks;
CREATE TRIGGER audit_tasks AFTER UPDATE ON public.departure_tasks FOR EACH ROW EXECUTE FUNCTION public.audit_operations();
DROP TRIGGER IF EXISTS audit_guides ON public.guides;
CREATE TRIGGER audit_guides AFTER INSERT OR UPDATE ON public.guides FOR EACH ROW EXECUTE FUNCTION public.audit_operations();
DROP TRIGGER IF EXISTS audit_itinerary ON public.departure_itinerary_items;
CREATE TRIGGER audit_itinerary AFTER INSERT OR UPDATE OR DELETE ON public.departure_itinerary_items FOR EACH ROW EXECUTE FUNCTION public.audit_operations();
DROP TRIGGER IF EXISTS audit_invitations ON public.staff_invitations;
CREATE TRIGGER audit_invitations AFTER INSERT OR UPDATE ON public.staff_invitations FOR EACH ROW EXECUTE FUNCTION public.audit_operations();
