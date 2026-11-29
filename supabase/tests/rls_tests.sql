-- Run against a LOCAL database after tests/local_shim.sql and the migrations.
-- Every check raises an exception on failure; a clean run prints PASS lines.
\set ON_ERROR_STOP on
\set QUIET on
BEGIN;

-- Fixtures (as superuser): an owner, a booking-staff member, a plain staff
-- member with no permissions, and an ordinary signed-in user.
INSERT INTO auth.users (id, email) VALUES
  ('00000000-0000-0000-0000-0000000000a1', 'owner@test.invalid'),
  ('00000000-0000-0000-0000-0000000000b1', 'bookings@test.invalid'),
  ('00000000-0000-0000-0000-0000000000c1', 'nobody@test.invalid'),
  ('00000000-0000-0000-0000-0000000000d1', 'customer@test.invalid');
INSERT INTO staff_profiles (user_id, role) VALUES ('00000000-0000-0000-0000-0000000000a1', 'owner');
INSERT INTO staff_profiles (user_id, role, can_manage_bookings)
  VALUES ('00000000-0000-0000-0000-0000000000b1', 'staff', true);
INSERT INTO staff_profiles (user_id, role) VALUES ('00000000-0000-0000-0000-0000000000c1', 'staff');
INSERT INTO experiences (id, title, description, category_slug, booking_mode, status) VALUES ('reef-discovery', 'Reef Discovery', 'A reef.', 'beach-sea', 'both', 'published');

-- service_role creates a booking, an enquiry and a review (as the functions do)
SET LOCAL ROLE service_role;
INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, status)
  VALUES ('reef-discovery', 'Reef Discovery', 'T. Customer', 'c@test.invalid', '+254700000000', current_date + 30, 2, 'pending');
INSERT INTO enquiries (name, email, message) VALUES ('E', 'e@test.invalid', 'hello');
INSERT INTO testimonials (author_name, rating, title, body, approved)
  VALUES ('R', 5, 'Great', 'A long enough review body text.', true);
RESET ROLE;
UPDATE bookings SET status = 'confirmed' WHERE customer_name = 'T. Customer'; -- inserts are forced to pending
UPDATE testimonials SET status = 'approved' WHERE author_name = 'R'; -- as superuser, standing in for an owner

CREATE OR REPLACE FUNCTION pg_temp.as_user(uid text, r text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  PERFORM set_config('request.jwt.claim.sub', uid, true);
  EXECUTE format('SET LOCAL ROLE %I', r);
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_fail(sql text, label text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  BEGIN
    EXECUTE sql;
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'PASS  %  (%)', label, left(SQLERRM, 60);
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL  % (statement succeeded)', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_rows(sql text, want int, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got int;
BEGIN
  EXECUTE 'SELECT count(*) FROM (' || sql || ') q' INTO got;
  IF got <> want THEN RAISE EXCEPTION 'FAIL  % (got % rows, wanted %)', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

CREATE OR REPLACE FUNCTION pg_temp.expect_updated(sql text, want int, label text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE got int;
BEGIN
  EXECUTE sql; GET DIAGNOSTICS got = ROW_COUNT;
  IF got <> want THEN RAISE EXCEPTION 'FAIL  % (changed % rows, wanted %)', label, got, want; END IF;
  RAISE NOTICE 'PASS  %', label;
END $$;

-- ---- anonymous visitors
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.expect_rows('SELECT id FROM experiences', 1, 'anon reads experiences');
SELECT pg_temp.expect_rows('SELECT id FROM testimonials', 1, 'anon reads approved testimonials only');
SELECT pg_temp.expect_fail($$INSERT INTO enquiries (name,email,message) VALUES ('x','x@x.io','m')$$, 'anon cannot insert enquiries directly');
SELECT pg_temp.expect_fail($$INSERT INTO testimonials (author_name,rating,title,body) VALUES ('x',5,'t','long enough body text here')$$, 'anon cannot insert testimonials directly');
SELECT pg_temp.expect_fail($$INSERT INTO bookings (experience_id,experience_title,customer_name,customer_email,customer_phone,preferred_date,guests) VALUES ('a','a','a','a@a.io','1',current_date,1)$$, 'anon cannot insert bookings');
SELECT pg_temp.expect_fail('SELECT id FROM bookings', 'anon cannot read bookings');
SELECT pg_temp.expect_fail('SELECT id FROM enquiries', 'anon cannot read enquiries');
SELECT pg_temp.expect_fail('SELECT user_id FROM staff_profiles', 'anon cannot read staff_profiles');
SELECT pg_temp.expect_fail('SELECT id FROM request_log', 'anon cannot read request_log');
SELECT pg_temp.expect_fail('SELECT moderated_by FROM testimonials', 'anon cannot read moderation columns');
SELECT pg_temp.expect_fail('SELECT updated_by FROM experiences', 'anon cannot read experiences.updated_by');
SELECT pg_temp.expect_fail($$UPDATE experiences SET booking_mode='booking'$$, 'anon cannot edit experiences');
RESET ROLE;

-- ---- signed-in user with no staff row
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d1', 'authenticated');
SELECT pg_temp.expect_rows('SELECT id FROM bookings', 0, 'plain user sees no bookings');
SELECT pg_temp.expect_rows('SELECT id FROM enquiries', 0, 'plain user sees no enquiries');
SELECT pg_temp.expect_rows('SELECT user_id FROM staff_profiles', 0, 'plain user sees no staff');
SELECT pg_temp.expect_fail($$INSERT INTO staff_profiles (user_id, role) VALUES ('00000000-0000-0000-0000-0000000000d1','owner')$$, 'plain user cannot self-promote');
SELECT pg_temp.expect_updated($$UPDATE experiences SET booking_mode='booking'$$, 0, 'plain user cannot edit experiences');
SELECT pg_temp.expect_updated($$UPDATE testimonials SET status='approved'$$, 0, 'plain user cannot approve reviews');
RESET ROLE;

-- ---- staff with no permissions
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1', 'authenticated');
SELECT pg_temp.expect_rows('SELECT id FROM bookings', 0, 'unprivileged staff sees no bookings');
SELECT pg_temp.expect_rows('SELECT user_id FROM staff_profiles', 1, 'staff sees only own profile');
SELECT pg_temp.expect_updated($$UPDATE staff_profiles SET role='owner' WHERE user_id='00000000-0000-0000-0000-0000000000c1'$$, 0, 'staff cannot promote self to owner');
RESET ROLE;

-- ---- booking staff
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1', 'authenticated');
SELECT pg_temp.expect_rows('SELECT id FROM bookings', 1, 'booking staff reads bookings');
SELECT pg_temp.expect_rows('SELECT id FROM enquiries', 0, 'booking staff cannot read enquiries (no permission)');
SELECT pg_temp.expect_updated($$UPDATE experiences SET booking_mode='booking'$$, 0, 'booking staff cannot edit experiences');
SELECT pg_temp.expect_fail($$UPDATE bookings SET customer_email='evil@x.io'$$, 'staff cannot edit customer email (column grant)');
SELECT pg_temp.expect_fail($$UPDATE bookings SET payment_status='paid'$$, 'staff cannot mark payment (column grant)');
SELECT pg_temp.expect_fail($$UPDATE bookings SET status='pending'$$, 'confirmed -> pending blocked');
SELECT pg_temp.expect_updated($$UPDATE bookings SET status='completed'$$, 1, 'confirmed -> completed allowed');
SELECT pg_temp.expect_fail($$UPDATE bookings SET status='cancelled'$$, 'completed is terminal');
SELECT pg_temp.expect_updated($$UPDATE testimonials SET status='rejected'$$, 0, 'booking staff cannot moderate reviews');
RESET ROLE;

-- ---- owner
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1', 'authenticated');
SELECT pg_temp.expect_rows('SELECT id FROM enquiries', 1, 'owner reads enquiries');
SELECT pg_temp.expect_rows('SELECT user_id FROM staff_profiles', 3, 'owner reads all staff');
SELECT pg_temp.expect_updated($$UPDATE experiences SET booking_mode='booking', price_from=100, price_currency='KES'$$, 1, 'owner edits experience');
SELECT pg_temp.expect_fail($$UPDATE experiences SET price_currency=NULL$$, 'price without currency rejected');
SELECT pg_temp.expect_fail($$UPDATE experiences SET price_from=-5$$, 'negative price rejected');
SELECT pg_temp.expect_fail($$UPDATE experiences SET available_from='2027-02-01', available_to='2027-01-01'$$, 'inverted availability rejected');
SELECT pg_temp.expect_fail($$UPDATE experiences SET hero_image='http://insecure.example/x.jpg'$$, 'non-https image rejected');
SELECT pg_temp.expect_updated($$UPDATE staff_profiles SET can_manage_enquiries=true WHERE user_id='00000000-0000-0000-0000-0000000000c1'$$, 1, 'owner grants a permission');
SELECT pg_temp.expect_fail($$UPDATE staff_profiles SET role='staff' WHERE role='owner'$$, 'last owner cannot be demoted');
SELECT pg_temp.expect_fail($$DELETE FROM staff_profiles WHERE role='owner'$$, 'last owner cannot be deleted');
SELECT pg_temp.expect_fail($$UPDATE staff_profiles SET is_active=false WHERE role='owner'$$, 'last owner cannot be deactivated');
-- reviews: owner approval, approved mirrors status
SELECT pg_temp.expect_updated($$UPDATE testimonials SET status='rejected'$$, 1, 'owner rejects review');
RESET ROLE;

DO $$ BEGIN
  IF (SELECT approved FROM testimonials LIMIT 1) THEN RAISE EXCEPTION 'FAIL approved should follow rejected status'; END IF;
  IF (SELECT moderated_by FROM testimonials LIMIT 1) IS DISTINCT FROM '00000000-0000-0000-0000-0000000000a1'::uuid THEN
    RAISE EXCEPTION 'FAIL moderated_by not recorded'; END IF;
  RAISE NOTICE 'PASS  approved mirrors status; moderator recorded';
END $$;

-- ---- service role: new rows are forced pending / unapproved
SET LOCAL ROLE service_role;
INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, status, confirmed_at)
  VALUES ('reef-discovery','Reef Discovery','N','n@test.invalid','+254711111111', current_date+10, 3, 'confirmed', now());
INSERT INTO testimonials (author_name, rating, title, body, approved, status)
  VALUES ('Sneaky', 5, 'x', 'long enough body text here', true, 'approved');
RESET ROLE;
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM bookings WHERE customer_name='N' AND (status <> 'pending' OR confirmed_at IS NOT NULL)) THEN
    RAISE EXCEPTION 'FAIL booking was inserted as non-pending'; END IF;
  IF EXISTS (SELECT 1 FROM testimonials WHERE author_name='Sneaky' AND (approved OR status <> 'pending')) THEN
    RAISE EXCEPTION 'FAIL review was inserted pre-approved'; END IF;
  IF NOT EXISTS (SELECT 1 FROM bookings WHERE reference ~ '^RFT-[A-Z2-9]{6}$') THEN
    RAISE EXCEPTION 'FAIL reference format'; END IF;
  RAISE NOTICE 'PASS  inserts always start pending/unapproved; reference generated';
END $$;

ROLLBACK;
