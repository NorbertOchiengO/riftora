/*
# RIFTORA: experience CMS, availability, enquiry CRM, change log, media storage

Non-destructive. Existing rows are kept. Existing built-in experiences keep
showing publicly (no row = published defaults); rows created earlier are
back-filled to 'published' or 'unpublished' from their old is_active flag.

1. experiences: slug, status workflow (draft -> review -> published ->
   unpublished / archived), full content fields, poster path.
   Public read is now limited to PUBLISHED rows. Staff can read all rows.
   Only an owner can publish / unpublish / archive.
2. experience_availability: dates an experience accepts booking requests, with
   optional capacity. Confirming a booking can never exceed capacity (row lock,
   trigger-enforced), and requests for closed / not-offered dates are refused
   by the database itself.
3. enquiries: assignment, follow-up date, notes table, 'converted' status.
   bookings: follow-up date.
4. audit_log: who changed what (owner-readable only; written by triggers).
5. Functions: dashboard_stats(), customer_list(), open_dates(),
   availability_overview(), unpublished_experience_ids(), update_my_profile().
6. Storage bucket `experience-media` (public read; only staff with the
   experiences permission can write under experiences/).
*/

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.is_staff()
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.staff_profiles WHERE user_id = auth.uid() AND is_active);
$$;
REVOKE ALL ON FUNCTION public.is_staff() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_staff() TO authenticated;

-- ---------------------------------------------------------------------------
-- audit_log (written only by triggers)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor uuid,
  actor_name text,
  action text NOT NULL,
  entity text NOT NULL,
  entity_id text,
  summary text NOT NULL,
  detail jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON public.audit_log (created_at DESC);
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.audit_log FROM anon, authenticated;
GRANT SELECT ON public.audit_log TO authenticated;
DROP POLICY IF EXISTS "Owners read the change log" ON public.audit_log;
CREATE POLICY "Owners read the change log" ON public.audit_log FOR SELECT TO authenticated USING (public.is_owner());

CREATE OR REPLACE FUNCTION public.log_audit(p_action text, p_entity text, p_entity_id text, p_summary text, p_detail jsonb DEFAULT NULL)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE who text;
BEGIN
  SELECT display_name INTO who FROM public.staff_profiles WHERE user_id = auth.uid();
  INSERT INTO public.audit_log (actor, actor_name, action, entity, entity_id, summary, detail)
  VALUES (auth.uid(), who, p_action, p_entity, p_entity_id, left(p_summary, 300), p_detail);
END $$;
REVOKE ALL ON FUNCTION public.log_audit(text, text, text, text, jsonb) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- experiences: content, status workflow, visibility
-- ---------------------------------------------------------------------------
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS slug text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS status text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS tagline text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS full_description text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS destination text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS location text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS highlights jsonb;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS includes jsonb;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS excludes jsonb;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS important_info text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS pricing_unit text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS poster_path text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS poster_alt text;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS published_at timestamptz;
ALTER TABLE public.experiences ADD COLUMN IF NOT EXISTS published_by uuid;

UPDATE public.experiences SET status = CASE WHEN is_active THEN 'published' ELSE 'unpublished' END WHERE status IS NULL;
ALTER TABLE public.experiences ALTER COLUMN status SET DEFAULT 'draft';
ALTER TABLE public.experiences ALTER COLUMN status SET NOT NULL;

DO $$ BEGIN
  ALTER TABLE public.experiences
    ADD CONSTRAINT experiences_status_check CHECK (status IN ('draft', 'review', 'published', 'unpublished', 'archived')),
    ADD CONSTRAINT experiences_slug_check CHECK (slug IS NULL OR slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
    ADD CONSTRAINT experiences_tagline_len CHECK (tagline IS NULL OR char_length(tagline) <= 200),
    ADD CONSTRAINT experiences_full_desc_len CHECK (full_description IS NULL OR char_length(full_description) <= 8000),
    ADD CONSTRAINT experiences_dest_len CHECK (destination IS NULL OR char_length(destination) <= 120),
    ADD CONSTRAINT experiences_loc_len CHECK (location IS NULL OR char_length(location) <= 200),
    ADD CONSTRAINT experiences_highlights_arr CHECK (highlights IS NULL OR (jsonb_typeof(highlights) = 'array' AND jsonb_array_length(highlights) <= 20)),
    ADD CONSTRAINT experiences_includes_arr CHECK (includes IS NULL OR (jsonb_typeof(includes) = 'array' AND jsonb_array_length(includes) <= 30)),
    ADD CONSTRAINT experiences_excludes_arr CHECK (excludes IS NULL OR (jsonb_typeof(excludes) = 'array' AND jsonb_array_length(excludes) <= 30)),
    ADD CONSTRAINT experiences_important_len CHECK (important_info IS NULL OR char_length(important_info) <= 3000),
    ADD CONSTRAINT experiences_unit_len CHECK (pricing_unit IS NULL OR char_length(pricing_unit) <= 40),
    ADD CONSTRAINT experiences_poster_path_len CHECK (poster_path IS NULL OR char_length(poster_path) <= 300),
    ADD CONSTRAINT experiences_poster_alt_len CHECK (poster_alt IS NULL OR char_length(poster_alt) <= 200);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS experiences_slug_key ON public.experiences (lower(slug)) WHERE slug IS NOT NULL;
CREATE INDEX IF NOT EXISTS experiences_status_idx ON public.experiences (status, sort_order);

-- is_active mirrors "published" (older code reads it); publishing rules.
CREATE OR REPLACE FUNCTION public.experiences_stamp()
RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE changing boolean;
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();

  -- Older code wrote is_active only. Honour it when status did not change.
  IF TG_OP = 'UPDATE' AND NEW.status IS NOT DISTINCT FROM OLD.status AND NEW.is_active IS DISTINCT FROM OLD.is_active THEN
    NEW.status := CASE WHEN NEW.is_active THEN 'published' ELSE 'unpublished' END;
  END IF;

  IF TG_OP = 'INSERT' THEN
    changing := true;
  ELSE
    changing := NEW.status IS DISTINCT FROM OLD.status;
  END IF;
  IF changing THEN
    -- Going live, coming down, or archiving is an owner decision.
    IF NEW.status IN ('published', 'unpublished', 'archived')
       AND auth.uid() IS NOT NULL AND NOT public.is_owner() THEN
      RAISE EXCEPTION 'Only an owner can publish, unpublish or archive an experience.';
    END IF;
    IF NEW.status = 'published' THEN
      IF coalesce(btrim(NEW.title), '') = '' OR coalesce(btrim(NEW.description), '') = '' OR NEW.category_slug IS NULL THEN
        RAISE EXCEPTION 'A title, a short description and a category are required before publishing.';
      END IF;
      NEW.published_at := now();
      NEW.published_by := auth.uid();
    END IF;
  END IF;

  NEW.is_active := (NEW.status = 'published');
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS experiences_stamp ON public.experiences;
CREATE TRIGGER experiences_stamp BEFORE INSERT OR UPDATE ON public.experiences
  FOR EACH ROW EXECUTE FUNCTION public.experiences_stamp();

-- Visibility: the public sees PUBLISHED rows only. Any active staff see all.
REVOKE ALL ON public.experiences FROM anon, authenticated;
GRANT SELECT (id, slug, status, title, tagline, description, full_description, category, category_slug,
  booking_mode, is_active, duration_label, price_from, price_currency, price_note, pricing_unit,
  availability_note, available_from, available_to, min_group_size, max_group_size, sort_order,
  itinerary, gallery, hero_image, card_image, poster_path, poster_alt, destination, location,
  highlights, includes, excludes, important_info, published_at, updated_at)
  ON public.experiences TO anon, authenticated;
GRANT INSERT, UPDATE, DELETE ON public.experiences TO authenticated;
GRANT SELECT ON public.experiences TO service_role;

DROP POLICY IF EXISTS "Anyone can read experiences" ON public.experiences;
DROP POLICY IF EXISTS "Public reads published experiences" ON public.experiences;
CREATE POLICY "Public reads published experiences"
  ON public.experiences FOR SELECT TO anon, authenticated USING (status = 'published');
DROP POLICY IF EXISTS "Staff read every experience" ON public.experiences;
CREATE POLICY "Staff read every experience"
  ON public.experiences FOR SELECT TO authenticated USING (public.is_staff());

-- Built-in (code) experiences have no row until the team edits them. To hide
-- one, its row is set to unpublished/archived: the site needs those ids (only
-- the ids) to know which built-ins to hide.
CREATE OR REPLACE FUNCTION public.unpublished_experience_ids()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(id), '{}') FROM public.experiences WHERE status <> 'published';
$$;
REVOKE ALL ON FUNCTION public.unpublished_experience_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unpublished_experience_ids() TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- experience_availability
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.experience_availability (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experience_id text NOT NULL CHECK (experience_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(experience_id) <= 80),
  on_date date NOT NULL,
  capacity integer CHECK (capacity IS NULL OR capacity BETWEEN 1 AND 5000),
  is_open boolean NOT NULL DEFAULT true,
  note text CHECK (note IS NULL OR char_length(note) <= 300),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (experience_id, on_date)
);
CREATE INDEX IF NOT EXISTS availability_date_idx ON public.experience_availability (on_date);
ALTER TABLE public.experience_availability ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.experience_availability FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.experience_availability TO authenticated;
GRANT SELECT ON public.experience_availability TO service_role;

DROP POLICY IF EXISTS "Staff read availability" ON public.experience_availability;
CREATE POLICY "Staff read availability" ON public.experience_availability FOR SELECT TO authenticated USING (public.is_staff());
DROP POLICY IF EXISTS "Experience staff manage availability" ON public.experience_availability;
CREATE POLICY "Experience staff manage availability" ON public.experience_availability FOR ALL TO authenticated
  USING (public.has_permission('experiences')) WITH CHECK (public.has_permission('experiences'));

CREATE OR REPLACE FUNCTION public.availability_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE used integer;
BEGIN
  NEW.updated_at := now();
  IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid(); END IF;
  -- Capacity can never be lowered below places already confirmed.
  IF NEW.capacity IS NOT NULL THEN
    SELECT coalesce(sum(guests), 0) INTO used FROM public.bookings
      WHERE experience_id = NEW.experience_id AND preferred_date = NEW.on_date AND status = 'confirmed';
    IF used > NEW.capacity THEN
      RAISE EXCEPTION 'Capacity cannot be below the % places already confirmed for that date.', used;
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS availability_stamp ON public.experience_availability;
CREATE TRIGGER availability_stamp BEFORE INSERT OR UPDATE ON public.experience_availability
  FOR EACH ROW EXECUTE FUNCTION public.availability_stamp();

-- Closing / removing a date that already has confirmed bookings is refused.
CREATE OR REPLACE FUNCTION public.availability_protect()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF (TG_OP = 'DELETE' OR NOT NEW.is_open) AND EXISTS (
    SELECT 1 FROM public.bookings WHERE experience_id = OLD.experience_id AND preferred_date = OLD.on_date AND status = 'confirmed'
  ) THEN
    RAISE EXCEPTION 'That date has confirmed bookings. Cancel them first.';
  END IF;
  RETURN CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;
END $$;
DROP TRIGGER IF EXISTS availability_protect ON public.experience_availability;
CREATE TRIGGER availability_protect BEFORE UPDATE OR DELETE ON public.experience_availability
  FOR EACH ROW EXECUTE FUNCTION public.availability_protect();

-- Booking rules at the database level (the Edge Function checks too).
ALTER TABLE public.bookings ADD COLUMN IF NOT EXISTS follow_up_on date;
CREATE INDEX IF NOT EXISTS bookings_date_idx ON public.bookings (preferred_date, status);
GRANT UPDATE (follow_up_on) ON public.bookings TO authenticated;

CREATE OR REPLACE FUNCTION public.bookings_confirm_capacity()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.experience_availability%ROWTYPE; used integer; any_dates boolean;
BEGIN
  IF NEW.status = 'confirmed' AND OLD.status IS DISTINCT FROM 'confirmed' THEN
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
DROP TRIGGER IF EXISTS bookings_confirm_capacity ON public.bookings;
CREATE TRIGGER bookings_confirm_capacity BEFORE UPDATE ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_confirm_capacity();

CREATE OR REPLACE FUNCTION public.bookings_request_dates()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE a public.experience_availability%ROWTYPE; used integer; any_dates boolean;
BEGIN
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
DROP TRIGGER IF EXISTS bookings_request_dates ON public.bookings;
CREATE TRIGGER bookings_request_dates BEFORE INSERT ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.bookings_request_dates();

-- Public: dates still open for requests (no customer data).
CREATE OR REPLACE FUNCTION public.open_dates(p_experience text)
RETURNS TABLE (on_date date, remaining integer) LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.on_date,
         CASE WHEN a.capacity IS NULL THEN NULL
              ELSE a.capacity - coalesce((SELECT sum(b.guests) FROM public.bookings b
                    WHERE b.experience_id = a.experience_id AND b.preferred_date = a.on_date AND b.status = 'confirmed'), 0)::integer END
  FROM public.experience_availability a
  WHERE a.experience_id = p_experience AND a.is_open AND a.on_date >= current_date
    AND a.on_date <= current_date + 730
    AND EXISTS (SELECT 1 FROM public.experiences e WHERE e.id = a.experience_id AND e.status = 'published' AND e.booking_mode IN ('booking', 'both'))
    AND (a.capacity IS NULL OR a.capacity > coalesce((SELECT sum(b.guests) FROM public.bookings b
          WHERE b.experience_id = a.experience_id AND b.preferred_date = a.on_date AND b.status = 'confirmed'), 0))
  ORDER BY a.on_date LIMIT 400;
$$;
REVOKE ALL ON FUNCTION public.open_dates(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.open_dates(text) TO anon, authenticated, service_role;

-- Staff: availability with demand, for the calendar.
CREATE OR REPLACE FUNCTION public.availability_overview(p_experience text, p_from date, p_to date)
RETURNS TABLE (id uuid, on_date date, capacity integer, is_open boolean, note text, confirmed_guests integer, pending_guests integer, confirmed_bookings integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT a.id, a.on_date, a.capacity, a.is_open, a.note,
    coalesce((SELECT sum(b.guests) FROM public.bookings b WHERE b.experience_id = a.experience_id AND b.preferred_date = a.on_date AND b.status = 'confirmed'), 0)::integer,
    coalesce((SELECT sum(b.guests) FROM public.bookings b WHERE b.experience_id = a.experience_id AND b.preferred_date = a.on_date AND b.status = 'pending'), 0)::integer,
    (SELECT count(*) FROM public.bookings b WHERE b.experience_id = a.experience_id AND b.preferred_date = a.on_date AND b.status = 'confirmed')::integer
  FROM public.experience_availability a
  WHERE public.is_staff() AND a.experience_id = p_experience AND a.on_date BETWEEN p_from AND p_to
  ORDER BY a.on_date LIMIT 1000;
$$;
REVOKE ALL ON FUNCTION public.availability_overview(text, date, date) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.availability_overview(text, date, date) TO authenticated;

-- ---------------------------------------------------------------------------
-- enquiries: CRM fields + notes
-- ---------------------------------------------------------------------------
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS assigned_to uuid;
ALTER TABLE public.enquiries ADD COLUMN IF NOT EXISTS follow_up_on date;
ALTER TABLE public.enquiries DROP CONSTRAINT IF EXISTS enquiries_status_check;
ALTER TABLE public.enquiries ADD CONSTRAINT enquiries_status_check
  CHECK (status IN ('new', 'in_progress', 'replied', 'converted', 'closed')) NOT VALID;
CREATE INDEX IF NOT EXISTS enquiries_status_created_idx ON public.enquiries (status, created_at DESC);
CREATE INDEX IF NOT EXISTS enquiries_assigned_idx ON public.enquiries (assigned_to) WHERE assigned_to IS NOT NULL;
CREATE INDEX IF NOT EXISTS enquiries_email_idx ON public.enquiries (email);

GRANT UPDATE (status, assigned_to, follow_up_on) ON public.enquiries TO authenticated;
GRANT SELECT (assigned_to, follow_up_on) ON public.enquiries TO authenticated;

-- Staff may claim an unassigned enquiry or release their own. Only an owner
-- assigns to somebody else. The assignee must be active staff.
CREATE OR REPLACE FUNCTION public.enquiries_assign_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND auth.uid() IS NOT NULL AND NOT public.is_owner() THEN
    IF NOT ((NEW.assigned_to = auth.uid() AND OLD.assigned_to IS NULL) OR (NEW.assigned_to IS NULL AND OLD.assigned_to = auth.uid())) THEN
      RAISE EXCEPTION 'You can only claim an unassigned enquiry or release your own.';
    END IF;
  END IF;
  IF NEW.assigned_to IS NOT NULL AND NEW.assigned_to IS DISTINCT FROM OLD.assigned_to AND NOT EXISTS (
    SELECT 1 FROM public.staff_profiles WHERE user_id = NEW.assigned_to AND is_active
      AND (role = 'owner' OR can_manage_enquiries)
  ) THEN
    RAISE EXCEPTION 'That person cannot be assigned enquiries.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enquiries_assign_guard ON public.enquiries;
CREATE TRIGGER enquiries_assign_guard BEFORE UPDATE ON public.enquiries
  FOR EACH ROW EXECUTE FUNCTION public.enquiries_assign_guard();

CREATE TABLE IF NOT EXISTS public.enquiry_notes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enquiry_id uuid NOT NULL REFERENCES public.enquiries(id) ON DELETE CASCADE,
  author uuid NOT NULL,
  author_name text,
  body text NOT NULL CHECK (char_length(btrim(body)) BETWEEN 1 AND 2000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS enquiry_notes_enquiry_idx ON public.enquiry_notes (enquiry_id, created_at);
ALTER TABLE public.enquiry_notes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.enquiry_notes FROM anon, authenticated;
GRANT SELECT ON public.enquiry_notes TO authenticated;
GRANT INSERT (enquiry_id, body) ON public.enquiry_notes TO authenticated;

CREATE OR REPLACE FUNCTION public.enquiry_notes_stamp()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  NEW.author := auth.uid();
  SELECT display_name INTO NEW.author_name FROM public.staff_profiles WHERE user_id = auth.uid();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS enquiry_notes_stamp ON public.enquiry_notes;
CREATE TRIGGER enquiry_notes_stamp BEFORE INSERT ON public.enquiry_notes
  FOR EACH ROW EXECUTE FUNCTION public.enquiry_notes_stamp();

DROP POLICY IF EXISTS "Enquiry staff read notes" ON public.enquiry_notes;
CREATE POLICY "Enquiry staff read notes" ON public.enquiry_notes FOR SELECT TO authenticated USING (public.has_permission('enquiries'));
DROP POLICY IF EXISTS "Enquiry staff add notes" ON public.enquiry_notes;
CREATE POLICY "Enquiry staff add notes" ON public.enquiry_notes FOR INSERT TO authenticated WITH CHECK (public.has_permission('enquiries'));
-- notes are append-only: no UPDATE or DELETE grant for anyone

-- ---------------------------------------------------------------------------
-- Change log triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.audit_experiences() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit('experience.created', 'experience', NEW.id, 'Created experience ' || coalesce(NEW.title, NEW.id) || ' (' || NEW.status || ')');
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.log_audit('experience.deleted', 'experience', OLD.id, 'Deleted experience record ' || coalesce(OLD.title, OLD.id));
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit('experience.status', 'experience', NEW.id, coalesce(NEW.title, NEW.id) || ': ' || OLD.status || ' to ' || NEW.status);
  ELSIF to_jsonb(NEW) - 'updated_at' - 'updated_by' IS DISTINCT FROM to_jsonb(OLD) - 'updated_at' - 'updated_by' THEN
    PERFORM public.log_audit('experience.updated', 'experience', NEW.id, 'Edited ' || coalesce(NEW.title, NEW.id));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_experiences ON public.experiences;
CREATE TRIGGER audit_experiences AFTER INSERT OR UPDATE OR DELETE ON public.experiences FOR EACH ROW EXECUTE FUNCTION public.audit_experiences();

CREATE OR REPLACE FUNCTION public.audit_bookings() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit('booking.status', 'booking', NEW.reference, NEW.reference || ': ' || OLD.status || ' to ' || NEW.status);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_bookings ON public.bookings;
CREATE TRIGGER audit_bookings AFTER UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.audit_bookings();

CREATE OR REPLACE FUNCTION public.audit_testimonials() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit('review.status', 'review', NEW.id::text, 'Review "' || left(NEW.title, 60) || '": ' || OLD.status || ' to ' || NEW.status);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_testimonials ON public.testimonials;
CREATE TRIGGER audit_testimonials AFTER UPDATE ON public.testimonials FOR EACH ROW EXECUTE FUNCTION public.audit_testimonials();

CREATE OR REPLACE FUNCTION public.audit_staff() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit('team.added', 'team', NEW.user_id::text, 'Added ' || coalesce(NEW.display_name, 'a team member') || ' as ' || NEW.role);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.log_audit('team.removed', 'team', OLD.user_id::text, 'Removed ' || coalesce(OLD.display_name, 'a team member'));
  ELSIF (NEW.role, NEW.is_active, NEW.can_manage_bookings, NEW.can_manage_enquiries, NEW.can_manage_experiences)
        IS DISTINCT FROM (OLD.role, OLD.is_active, OLD.can_manage_bookings, OLD.can_manage_enquiries, OLD.can_manage_experiences) THEN
    PERFORM public.log_audit('team.permissions', 'team', NEW.user_id::text, 'Changed access for ' || coalesce(NEW.display_name, 'a team member'),
      jsonb_build_object('role', NEW.role, 'active', NEW.is_active, 'bookings', NEW.can_manage_bookings, 'enquiries', NEW.can_manage_enquiries, 'experiences', NEW.can_manage_experiences));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_staff ON public.staff_profiles;
CREATE TRIGGER audit_staff AFTER INSERT OR UPDATE OR DELETE ON public.staff_profiles FOR EACH ROW EXECUTE FUNCTION public.audit_staff();

CREATE OR REPLACE FUNCTION public.audit_availability() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.log_audit('availability.removed', 'availability', OLD.experience_id, OLD.experience_id || ': removed ' || OLD.on_date);
  ELSIF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit('availability.added', 'availability', NEW.experience_id, NEW.experience_id || ': added ' || NEW.on_date);
  ELSE
    PERFORM public.log_audit('availability.updated', 'availability', NEW.experience_id, NEW.experience_id || ': updated ' || NEW.on_date);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_availability ON public.experience_availability;
CREATE TRIGGER audit_availability AFTER INSERT OR UPDATE OR DELETE ON public.experience_availability FOR EACH ROW EXECUTE FUNCTION public.audit_availability();

CREATE OR REPLACE FUNCTION public.audit_enquiries() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit('enquiry.status', 'enquiry', NEW.id::text, 'Enquiry from ' || left(NEW.name, 60) || ': ' || OLD.status || ' to ' || NEW.status);
  END IF;
  IF NEW.assigned_to IS DISTINCT FROM OLD.assigned_to THEN
    PERFORM public.log_audit('enquiry.assigned', 'enquiry', NEW.id::text, 'Enquiry from ' || left(NEW.name, 60) || CASE WHEN NEW.assigned_to IS NULL THEN ' unassigned' ELSE ' assigned' END);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_enquiries ON public.enquiries;
CREATE TRIGGER audit_enquiries AFTER UPDATE ON public.enquiries FOR EACH ROW EXECUTE FUNCTION public.audit_enquiries();

-- ---------------------------------------------------------------------------
-- Own profile (display name only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.update_my_profile(p_display_name text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_display_name IS NULL OR char_length(btrim(p_display_name)) NOT BETWEEN 1 AND 120 THEN
    RAISE EXCEPTION 'Enter a name of up to 120 characters.';
  END IF;
  UPDATE public.staff_profiles SET display_name = btrim(p_display_name) WHERE user_id = auth.uid() AND is_active;
END $$;
REVOKE ALL ON FUNCTION public.update_my_profile(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.update_my_profile(text) TO authenticated;

-- ---------------------------------------------------------------------------
-- Reporting (permission-gated; one round trip for the dashboards)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.dashboard_stats(p_months integer DEFAULT 6)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE
  m integer := least(greatest(coalesce(p_months, 6), 1), 24);
  since date := (date_trunc('month', current_date) - ((m - 1) || ' months')::interval)::date;
  can_b boolean := public.has_permission('bookings');
  can_e boolean := public.has_permission('enquiries');
  owner boolean := public.is_owner();
  res jsonb := '{}'::jsonb;
BEGIN
  IF NOT public.is_staff() THEN RETURN NULL; END IF;

  IF can_b THEN
    res := res || jsonb_build_object('bookings', jsonb_build_object(
      'total', (SELECT count(*) FROM bookings),
      'by_status', (SELECT coalesce(jsonb_object_agg(status, c), '{}') FROM (SELECT status, count(*) c FROM bookings GROUP BY status) s),
      'upcoming_departures', (SELECT count(*) FROM bookings WHERE status = 'confirmed' AND preferred_date BETWEEN current_date AND current_date + 30),
      'follow_ups_due', (SELECT count(*) FROM bookings WHERE follow_up_on <= current_date AND status IN ('pending', 'confirmed')),
      'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', to_char(g, 'YYYY-MM'), 'count',
          (SELECT count(*) FROM bookings b WHERE date_trunc('month', b.created_at) = g)) ORDER BY g), '[]')
          FROM generate_series(date_trunc('month', since::timestamp), date_trunc('month', current_date::timestamp), interval '1 month') g),
      'popular', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', experience_id, 'title', t, 'count', c)), '[]')
          FROM (SELECT experience_id, max(experience_title) t, count(*) c FROM bookings GROUP BY experience_id ORDER BY count(*) DESC LIMIT 6) p)
    ));
  END IF;

  IF can_e THEN
    res := res || jsonb_build_object('enquiries', jsonb_build_object(
      'total', (SELECT count(*) FROM enquiries),
      'by_status', (SELECT coalesce(jsonb_object_agg(status, c), '{}') FROM (SELECT status, count(*) c FROM enquiries GROUP BY status) s),
      'unassigned', (SELECT count(*) FROM enquiries WHERE assigned_to IS NULL AND status IN ('new', 'in_progress')),
      'mine', (SELECT count(*) FROM enquiries WHERE assigned_to = auth.uid() AND status IN ('new', 'in_progress', 'replied')),
      'follow_ups_due', (SELECT count(*) FROM enquiries WHERE follow_up_on <= current_date AND status IN ('new', 'in_progress', 'replied')),
      'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', to_char(g, 'YYYY-MM'),
          'count', (SELECT count(*) FROM enquiries e WHERE date_trunc('month', e.created_at) = g),
          'converted', (SELECT count(*) FROM enquiries e WHERE date_trunc('month', e.created_at) = g AND e.status = 'converted')) ORDER BY g), '[]')
          FROM generate_series(date_trunc('month', since::timestamp), date_trunc('month', current_date::timestamp), interval '1 month') g),
      'popular', (SELECT coalesce(jsonb_agg(jsonb_build_object('id', experience_id, 'title', t, 'count', c)), '[]')
          FROM (SELECT experience_id, max(experience_title) t, count(*) c FROM enquiries WHERE experience_id IS NOT NULL GROUP BY experience_id ORDER BY count(*) DESC LIMIT 6) p)
    ));
  END IF;

  res := res || jsonb_build_object('experiences', jsonb_build_object(
    'by_status', (SELECT coalesce(jsonb_object_agg(status, c), '{}') FROM (SELECT status, count(*) c FROM experiences GROUP BY status) s)));

  IF owner THEN
    res := res || jsonb_build_object(
      'reviews', (SELECT coalesce(jsonb_object_agg(status, c), '{}') FROM (SELECT status, count(*) c FROM testimonials GROUP BY status) s),
      'team', (SELECT count(*) FROM staff_profiles WHERE is_active),
      'activity', (SELECT coalesce(jsonb_agg(to_jsonb(a)), '[]') FROM (SELECT id, actor_name, action, summary, created_at FROM audit_log ORDER BY id DESC LIMIT 10) a));
  END IF;

  IF can_b OR can_e THEN
    res := res || jsonb_build_object('customers', (
      WITH seen AS (
        SELECT lower(customer_email) email, min(created_at) first_seen FROM bookings WHERE can_b GROUP BY 1
        UNION ALL
        SELECT lower(email), min(created_at) FROM enquiries WHERE can_e GROUP BY 1
      ), uniq AS (SELECT email, min(first_seen) first_seen FROM seen GROUP BY email)
      SELECT jsonb_build_object(
        'total', (SELECT count(*) FROM uniq),
        'series', (SELECT coalesce(jsonb_agg(jsonb_build_object('month', to_char(g, 'YYYY-MM'),
            'count', (SELECT count(*) FROM uniq u WHERE date_trunc('month', u.first_seen) = g)) ORDER BY g), '[]')
            FROM generate_series(date_trunc('month', since::timestamp), date_trunc('month', current_date::timestamp), interval '1 month') g))));
  END IF;
  RETURN res;
END $$;
REVOKE ALL ON FUNCTION public.dashboard_stats(integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.dashboard_stats(integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.customer_list(p_search text DEFAULT NULL, p_limit integer DEFAULT 25, p_offset integer DEFAULT 0)
RETURNS TABLE (email text, name text, phone text, bookings integer, enquiries integer, first_seen timestamptz, last_seen timestamptz, total_count bigint)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public AS $$
DECLARE can_b boolean := public.has_permission('bookings'); can_e boolean := public.has_permission('enquiries');
        q text := nullif(btrim(coalesce(p_search, '')), '');
BEGIN
  IF NOT (can_b OR can_e) THEN RETURN; END IF;
  RETURN QUERY
  WITH rows AS (
    SELECT lower(b.customer_email) AS em, b.customer_name AS nm, b.customer_phone AS ph, 1 AS bk, 0 AS en, b.created_at AS at FROM bookings b WHERE can_b
    UNION ALL
    SELECT lower(e.email), e.name, e.phone, 0, 1, e.created_at FROM enquiries e WHERE can_e
  ), grouped AS (
    SELECT em, (array_agg(nm ORDER BY at DESC))[1] AS nm, (array_agg(ph ORDER BY at DESC) FILTER (WHERE ph IS NOT NULL))[1] AS ph,
           sum(bk)::integer AS bk, sum(en)::integer AS en, min(at) AS fs, max(at) AS ls
    FROM rows GROUP BY em
  ), filtered AS (
    SELECT * FROM grouped g WHERE q IS NULL OR g.em ILIKE '%' || replace(replace(q, '%', ''), '_', '') || '%' OR g.nm ILIKE '%' || replace(replace(q, '%', ''), '_', '') || '%'
  )
  SELECT f.em, f.nm, f.ph, f.bk, f.en, f.fs, f.ls, count(*) OVER ()
  FROM filtered f ORDER BY f.ls DESC LIMIT least(greatest(p_limit, 1), 100) OFFSET greatest(p_offset, 0);
END $$;
REVOKE ALL ON FUNCTION public.customer_list(text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.customer_list(text, integer, integer) TO authenticated;

-- ---------------------------------------------------------------------------
-- Storage: experience posters and gallery images
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'storage schema not found; skipping bucket setup (Supabase projects have it).';
    RETURN;
  END IF;
  INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  VALUES ('experience-media', 'experience-media', true, 5242880, ARRAY['image/jpeg', 'image/png', 'image/webp'])
  ON CONFLICT (id) DO UPDATE SET public = true, file_size_limit = 5242880,
    allowed_mime_types = ARRAY['image/jpeg', 'image/png', 'image/webp'];

  DROP POLICY IF EXISTS "Staff list experience media" ON storage.objects;
  CREATE POLICY "Staff list experience media" ON storage.objects FOR SELECT TO authenticated
    USING (bucket_id = 'experience-media' AND public.is_staff());
  DROP POLICY IF EXISTS "Experience staff upload media" ON storage.objects;
  CREATE POLICY "Experience staff upload media" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'experiences' AND public.has_permission('experiences'));
  DROP POLICY IF EXISTS "Experience staff replace media" ON storage.objects;
  CREATE POLICY "Experience staff replace media" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'experiences' AND public.has_permission('experiences'))
    WITH CHECK (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'experiences' AND public.has_permission('experiences'));
  DROP POLICY IF EXISTS "Experience staff delete media" ON storage.objects;
  CREATE POLICY "Experience staff delete media" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'experiences' AND public.has_permission('experiences'));
END $$;
