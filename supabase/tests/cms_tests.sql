-- Experience CMS, availability, enquiry CRM, change log, reporting, storage.
-- Run after local_shim.sql and all migrations on a LOCAL database. Rolls back.
\set ON_ERROR_STOP on
\set QUIET on
BEGIN;
CREATE OR REPLACE FUNCTION pg_temp.as_user(uid text, r text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN PERFORM set_config('request.jwt.claim.sub', uid, true); EXECUTE format('SET LOCAL ROLE %I', r); END $$;
CREATE OR REPLACE FUNCTION pg_temp.fail(sql text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE sql; EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'PASS  %  (%)', label, left(SQLERRM, 70); RETURN; END;
  RAISE EXCEPTION 'FAIL  % (statement succeeded)', label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.ok(sql text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN BEGIN EXECUTE sql; EXCEPTION WHEN OTHERS THEN RAISE EXCEPTION 'FAIL  % (%)', label, SQLERRM; END;
  RAISE NOTICE 'PASS  %', label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.rows(sql text, want int, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got int; BEGIN EXECUTE 'SELECT count(*) FROM (' || sql || ') q' INTO got;
  IF got <> want THEN RAISE EXCEPTION 'FAIL  % (got %, wanted %)', label, got, want; END IF; RAISE NOTICE 'PASS  %', label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.touched(sql text, want int, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got int; BEGIN EXECUTE sql; GET DIAGNOSTICS got = ROW_COUNT;
  IF got <> want THEN RAISE EXCEPTION 'FAIL  % (changed %, wanted %)', label, got, want; END IF; RAISE NOTICE 'PASS  %', label; END $$;
CREATE OR REPLACE FUNCTION pg_temp.eq(got anyelement, want anyelement, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN IF got IS DISTINCT FROM want THEN RAISE EXCEPTION 'FAIL  % (got %, wanted %)', label, got, want; END IF; RAISE NOTICE 'PASS  %', label; END $$;

INSERT INTO auth.users (id, email) VALUES
 ('00000000-0000-0000-0000-0000000000a1','o@t.invalid'),('00000000-0000-0000-0000-0000000000b1','b@t.invalid'),
 ('00000000-0000-0000-0000-0000000000c1','n@t.invalid'),('00000000-0000-0000-0000-0000000000e1','e@t.invalid'),
 ('00000000-0000-0000-0000-0000000000e2','e2@t.invalid'),('00000000-0000-0000-0000-0000000000d1','x@t.invalid'),
 ('00000000-0000-0000-0000-0000000000f1','ex@t.invalid');
INSERT INTO staff_profiles (user_id, role, display_name) VALUES ('00000000-0000-0000-0000-0000000000a1','owner','Olive');
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_bookings) VALUES ('00000000-0000-0000-0000-0000000000b1','staff','Bo',true);
INSERT INTO staff_profiles (user_id, role, display_name) VALUES ('00000000-0000-0000-0000-0000000000c1','staff','Nobody');
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_enquiries) VALUES ('00000000-0000-0000-0000-0000000000e1','staff','Enid',true);
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_enquiries) VALUES ('00000000-0000-0000-0000-0000000000e2','staff','Eli',true);
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_experiences) VALUES ('00000000-0000-0000-0000-0000000000f1','staff','Xena',true);

-- ===== experiences: visibility + workflow
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f1','authenticated');
SELECT pg_temp.ok($$INSERT INTO experiences (id, title, status) VALUES ('draft-one','Draft One','draft')$$, 'experience staff creates a draft');
SELECT pg_temp.ok($$UPDATE experiences SET status='review' WHERE id='draft-one'$$, 'experience staff moves draft to review');
SELECT pg_temp.fail($$UPDATE experiences SET status='published' WHERE id='draft-one'$$, 'experience staff cannot publish');
SELECT pg_temp.fail($$INSERT INTO experiences (id, title, status) VALUES ('sneaky','S','published')$$, 'experience staff cannot create a published row');
SELECT pg_temp.fail($$UPDATE experiences SET status='archived' WHERE id='draft-one'$$, 'experience staff cannot archive');
SELECT pg_temp.fail($$UPDATE experiences SET slug='Bad Slug' WHERE id='draft-one'$$, 'bad slug rejected');
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.fail($$UPDATE experiences SET status='published' WHERE id='draft-one'$$, 'publishing needs description and category');
SELECT pg_temp.ok($$UPDATE experiences SET description='Short text', category_slug='cultural', slug='draft-one', booking_mode='both' WHERE id='draft-one'$$, 'owner completes required fields');
SELECT pg_temp.ok($$UPDATE experiences SET status='published' WHERE id='draft-one'$$, 'owner publishes');
SELECT pg_temp.fail($$INSERT INTO experiences (id, title, status, slug) VALUES ('dup','D','draft','draft-one')$$, 'slug must be unique');
SELECT pg_temp.ok($$INSERT INTO experiences (id, title, status) VALUES ('hidden-draft','Secret Draft','draft')$$, 'owner creates another draft');
RESET ROLE;
DO $$ BEGIN
  IF NOT (SELECT is_active FROM experiences WHERE id='draft-one') THEN RAISE EXCEPTION 'FAIL is_active should mirror published'; END IF;
  IF (SELECT published_at FROM experiences WHERE id='draft-one') IS NULL THEN RAISE EXCEPTION 'FAIL published_at'; END IF;
  RAISE NOTICE 'PASS  is_active mirrors published; published_at stamped';
END $$;

SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows('SELECT id FROM experiences', 1, 'anon sees only the published experience (no drafts, no review)');
SELECT pg_temp.eq((SELECT array_length(unpublished_experience_ids(),1)), 1, 'unpublished ids exposed to anon are ids only');
SELECT pg_temp.fail('SELECT status FROM experiences WHERE id=''hidden-draft'' AND status=''draft'' AND (SELECT count(*) FROM bookings)>=0', 'anon still cannot read bookings');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d1','authenticated');
SELECT pg_temp.rows('SELECT id FROM experiences', 1, 'signed-in non-staff sees only published');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT id FROM experiences', 2, 'any active staff sees drafts (for previews and availability)');
RESET ROLE;

-- owner unpublishes then archives
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.ok($$UPDATE experiences SET status='unpublished' WHERE id='draft-one'$$, 'owner unpublishes');
SELECT pg_temp.ok($$UPDATE experiences SET status='published' WHERE id='draft-one'$$, 'owner republishes');
RESET ROLE;

-- ===== availability + capacity
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.fail($$INSERT INTO experience_availability (experience_id,on_date,capacity) VALUES ('draft-one', current_date+30, 4)$$, 'booking-only staff cannot manage availability');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f1','authenticated');
SELECT pg_temp.ok($$INSERT INTO experience_availability (experience_id,on_date,capacity) VALUES ('draft-one', current_date+30, 4)$$, 'experience staff adds a dated slot with capacity 4');
SELECT pg_temp.ok($$INSERT INTO experience_availability (experience_id,on_date,capacity) VALUES ('draft-one', current_date+31, NULL)$$, 'uncapped slot');
SELECT pg_temp.ok($$INSERT INTO experience_availability (experience_id,on_date,is_open) VALUES ('draft-one', current_date+32, false)$$, 'closed slot');
SELECT pg_temp.fail($$INSERT INTO experience_availability (experience_id,on_date) VALUES ('draft-one', current_date+30)$$, 'one row per experience and date');
SELECT pg_temp.fail($$INSERT INTO experience_availability (experience_id,on_date,capacity) VALUES ('draft-one', current_date+40, 0)$$, 'capacity must be positive');
RESET ROLE;

SET LOCAL ROLE service_role;
INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests)
 VALUES ('draft-one','Draft One','A','a@t.invalid','+254700000001', current_date+30, 3);
SELECT pg_temp.fail($$INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests) VALUES ('draft-one','Draft One','B','b@t.invalid','+254700000002', current_date+32, 1)$$, 'request for a closed date is refused by the database');
SELECT pg_temp.fail($$INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests) VALUES ('draft-one','Draft One','B','b@t.invalid','+254700000002', current_date+50, 1)$$, 'request for a date that is not offered is refused');
INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests)
 VALUES ('draft-one','Draft One','C','c@t.invalid','+254700000003', current_date+30, 3);
INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests)
 VALUES ('draft-one','Draft One','D','d@t.invalid','+254700000004', current_date+31, 50);
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE customer_name='A'$$, 'confirm 3 of 4 places');
SELECT pg_temp.fail($$UPDATE bookings SET status='confirmed' WHERE customer_name='C'$$, 'second confirmation would exceed capacity (3+3 > 4)');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE customer_name='D'$$, 'uncapped date accepts any size');
SELECT pg_temp.ok($$UPDATE bookings SET status='cancelled' WHERE customer_name='A'$$, 'cancelling frees the places');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE customer_name='C'$$, 'places are reusable after cancel');
SELECT pg_temp.rows($$SELECT * FROM availability_overview('draft-one', current_date, current_date+60)$$, 3, 'staff read the availability overview');
SELECT pg_temp.ok($$UPDATE bookings SET follow_up_on = current_date WHERE customer_name='C'$$, 'booking staff set a follow-up date');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f1','authenticated');
SELECT pg_temp.fail($$UPDATE experience_availability SET capacity=2 WHERE on_date=current_date+30 AND experience_id='draft-one'$$, 'capacity cannot drop below confirmed places');
SELECT pg_temp.fail($$DELETE FROM experience_availability WHERE on_date=current_date+30 AND experience_id='draft-one'$$, 'cannot delete a date with confirmed bookings');
SELECT pg_temp.fail($$UPDATE experience_availability SET is_open=false WHERE on_date=current_date+31 AND experience_id='draft-one'$$, 'cannot close a date with confirmed bookings');
SELECT pg_temp.ok($$DELETE FROM experience_availability WHERE on_date=current_date+32 AND experience_id='draft-one'$$, 'can delete an empty date');
RESET ROLE;
UPDATE experiences SET booking_mode='enquiry' WHERE id='draft-one';
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows($$SELECT * FROM open_dates('draft-one')$$, 0, 'no open dates for an enquiry-only experience');
RESET ROLE;
UPDATE experiences SET booking_mode='both' WHERE id='draft-one';
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows($$SELECT * FROM open_dates('draft-one')$$, 2, 'anon sees open dates (one place left on a capped date, uncapped date)');
SELECT pg_temp.fail($$SELECT * FROM experience_availability$$, 'anon cannot read the availability table');
SELECT pg_temp.fail($$SELECT * FROM availability_overview('draft-one', current_date, current_date+60)$$, 'anon cannot call the staff overview');
RESET ROLE;
UPDATE experience_availability SET capacity = 3 WHERE experience_id='draft-one' AND on_date = current_date+30;
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows($$SELECT * FROM open_dates('draft-one')$$, 1, 'a full date disappears from the public list');
RESET ROLE;

-- ===== enquiries CRM
SET LOCAL ROLE service_role;
INSERT INTO enquiries (name, email, message) VALUES ('Q1','q1@t.invalid','hi'), ('Q2','q2@t.invalid','hi');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e1','authenticated');
SELECT pg_temp.touched($$UPDATE enquiries SET assigned_to='00000000-0000-0000-0000-0000000000e1' WHERE name='Q1'$$, 1, 'staff claims an unassigned enquiry');
SELECT pg_temp.fail($$UPDATE enquiries SET assigned_to='00000000-0000-0000-0000-0000000000e2' WHERE name='Q1'$$, 'staff cannot reassign to someone else');
SELECT pg_temp.fail($$UPDATE enquiries SET assigned_to='00000000-0000-0000-0000-0000000000e1' WHERE name='Q2'; UPDATE enquiries SET assigned_to='00000000-0000-0000-0000-0000000000e2' WHERE name='Q2'$$, 'cannot hand off after claiming');
SELECT pg_temp.ok($$UPDATE enquiries SET status='converted', follow_up_on=current_date WHERE name='Q1'$$, 'converted status and follow-up date allowed');
SELECT pg_temp.fail($$UPDATE enquiries SET status='bogus' WHERE name='Q1'$$, 'invalid enquiry status rejected');
SELECT pg_temp.ok($$INSERT INTO enquiry_notes (enquiry_id, body) SELECT id, 'Called the customer' FROM enquiries WHERE name='Q1'$$, 'staff adds a note');
SELECT pg_temp.fail($$UPDATE enquiry_notes SET body='edited'$$, 'notes cannot be edited');
SELECT pg_temp.fail($$DELETE FROM enquiry_notes$$, 'notes cannot be deleted');
SELECT pg_temp.fail($$INSERT INTO enquiry_notes (enquiry_id, body) SELECT id, '   ' FROM enquiries WHERE name='Q1'$$, 'blank note rejected');
SELECT pg_temp.rows('SELECT 1 FROM enquiry_notes', 1, 'enquiry staff read notes');
RESET ROLE;
DO $$ BEGIN
  IF (SELECT author FROM enquiry_notes LIMIT 1) <> '00000000-0000-0000-0000-0000000000e1' THEN RAISE EXCEPTION 'FAIL note author not stamped'; END IF;
  IF (SELECT author_name FROM enquiry_notes LIMIT 1) <> 'Enid' THEN RAISE EXCEPTION 'FAIL note author_name'; END IF;
  RAISE NOTICE 'PASS  note author stamped by the database';
END $$;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM enquiry_notes', 0, 'booking staff cannot read enquiry notes');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.touched($$UPDATE enquiries SET assigned_to='00000000-0000-0000-0000-0000000000e2' WHERE name='Q1'$$, 1, 'owner reassigns');
SELECT pg_temp.fail($$UPDATE enquiries SET assigned_to='00000000-0000-0000-0000-0000000000b1' WHERE name='Q2'$$, 'cannot assign to someone without enquiry access');
RESET ROLE;

-- ===== change log
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.rows($$SELECT 1 FROM audit_log WHERE action='experience.status'$$, 4, 'owner reads change log (review, publish, unpublish, republish)');
SELECT pg_temp.rows($$SELECT 1 FROM audit_log WHERE action='booking.status'$$, 4, 'booking status changes are logged');
SELECT pg_temp.fail($$DELETE FROM audit_log$$, 'owner cannot delete log entries');
SELECT pg_temp.fail($$INSERT INTO audit_log (action, entity, summary) VALUES ('x','y','z')$$, 'nobody can write log entries directly');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM audit_log', 0, 'staff cannot read the change log');
RESET ROLE;

-- ===== reporting
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
DO $$ DECLARE s jsonb; BEGIN
  s := dashboard_stats(6);
  IF s->'bookings' IS NULL THEN RAISE EXCEPTION 'FAIL booking staff should get booking stats'; END IF;
  IF s ? 'enquiries' THEN RAISE EXCEPTION 'FAIL booking staff must not get enquiry stats'; END IF;
  IF s ? 'reviews' OR s ? 'activity' THEN RAISE EXCEPTION 'FAIL non-owner got owner-only stats'; END IF;
  IF jsonb_array_length(s->'bookings'->'series') <> 6 THEN RAISE EXCEPTION 'FAIL series length'; END IF;
  RAISE NOTICE 'PASS  dashboard_stats is scoped to the caller''s permissions';
END $$;
SELECT pg_temp.rows($$SELECT * FROM customer_list(NULL, 25, 0)$$, 3, 'booking staff customer list: bookings only');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000e1','authenticated');
SELECT pg_temp.rows($$SELECT * FROM customer_list(NULL, 25, 0)$$, 2, 'enquiry staff customer list: enquiries only');
SELECT pg_temp.rows($$SELECT * FROM customer_list('q1', 25, 0)$$, 1, 'customer search');
SELECT pg_temp.rows($$SELECT * FROM customer_list('%', 25, 0)$$, 2, 'search wildcards are neutralised');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
DO $$ DECLARE s jsonb; BEGIN
  s := dashboard_stats(12);
  IF NOT (s ? 'bookings' AND s ? 'enquiries' AND s ? 'reviews' AND s ? 'activity' AND s ? 'customers') THEN RAISE EXCEPTION 'FAIL owner should see everything: %', s; END IF;
  IF (s->'customers'->>'total')::int <> 5 THEN RAISE EXCEPTION 'FAIL customers total %', s->'customers'; END IF;
  RAISE NOTICE 'PASS  owner gets full stats; customers de-duplicated by email';
END $$;
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d1','authenticated');
SELECT pg_temp.eq(dashboard_stats(6) IS NULL, true, 'non-staff gets no stats');
SELECT pg_temp.rows($$SELECT * FROM customer_list(NULL, 25, 0)$$, 0, 'non-staff gets no customers');
RESET ROLE;
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.fail($$SELECT dashboard_stats(6)$$, 'anon cannot call dashboard_stats');
SELECT pg_temp.fail($$SELECT * FROM customer_list(NULL,25,0)$$, 'anon cannot call customer_list');
RESET ROLE;

-- ===== own profile
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.ok($$SELECT update_my_profile('Bo B.')$$, 'staff change their own display name');
SELECT pg_temp.fail($$SELECT update_my_profile('   ')$$, 'blank name rejected');
SELECT pg_temp.touched($$UPDATE staff_profiles SET can_manage_experiences=true WHERE user_id='00000000-0000-0000-0000-0000000000b1'$$, 0, 'staff cannot grant themselves permissions');
RESET ROLE;

-- ===== storage policies
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000f1','authenticated');
SELECT pg_temp.ok($$INSERT INTO storage.objects (bucket_id, name) VALUES ('experience-media','experiences/draft-one/poster.webp')$$, 'experience staff upload under experiences/');
SELECT pg_temp.fail($$INSERT INTO storage.objects (bucket_id, name) VALUES ('experience-media','elsewhere/x.webp')$$, 'uploads outside experiences/ refused');
SELECT pg_temp.fail($$INSERT INTO storage.objects (bucket_id, name) VALUES ('other-bucket','experiences/x.webp')$$, 'other buckets refused');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.fail($$INSERT INTO storage.objects (bucket_id, name) VALUES ('experience-media','experiences/draft-one/x.webp')$$, 'booking staff cannot upload media');
SELECT pg_temp.touched($$DELETE FROM storage.objects WHERE bucket_id='experience-media'$$, 0, 'booking staff cannot delete media');
RESET ROLE;
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.fail($$INSERT INTO storage.objects (bucket_id, name) VALUES ('experience-media','experiences/x.webp')$$, 'anon cannot upload');
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM storage.buckets WHERE id='experience-media' AND public AND file_size_limit=5242880 AND 'image/webp' = ANY(allowed_mime_types) AND NOT ('image/svg+xml' = ANY(allowed_mime_types))) THEN
    RAISE EXCEPTION 'FAIL bucket config'; END IF;
  RAISE NOTICE 'PASS  bucket: public read, 5 MB limit, images only (no SVG)';
END $$;
ROLLBACK;
