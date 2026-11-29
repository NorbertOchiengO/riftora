-- Trip operations, invitations, notifications, customers. Run after local_shim.sql and all migrations on a LOCAL database. Rolls back.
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


INSERT INTO auth.users (id, email, last_sign_in_at) VALUES
 ('00000000-0000-0000-0000-0000000000a1','o@t.invalid',now()),('00000000-0000-0000-0000-0000000000b1','b@t.invalid',now()),
 ('00000000-0000-0000-0000-0000000000c1','ops@t.invalid',now()),('00000000-0000-0000-0000-0000000000d1','enq@t.invalid',now()),
 ('00000000-0000-0000-0000-0000000000e1','inv@t.invalid',NULL),('00000000-0000-0000-0000-0000000000f1','lead@t.invalid',now());
INSERT INTO staff_profiles (user_id, role, display_name) VALUES ('00000000-0000-0000-0000-0000000000a1','owner','Olive');
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_bookings) VALUES ('00000000-0000-0000-0000-0000000000b1','staff','Bo',true);
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_operations) VALUES ('00000000-0000-0000-0000-0000000000c1','staff','Ops',true);
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_enquiries) VALUES ('00000000-0000-0000-0000-0000000000d1','staff','Enq',true);
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_operations) VALUES ('00000000-0000-0000-0000-0000000000f1','staff','Lead Staff',true);
INSERT INTO experiences (id, title, status, booking_mode, description, category_slug) VALUES ('mt-trek','Mount Trek','draft','both','d','mountain-trekking');
UPDATE experiences SET status='published' WHERE id='mt-trek';

-- ===== departures: permissions and validation
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$INSERT INTO trip_departures (id, experience_id, experience_title, activity_category, name, departure_date, return_date, capacity, status) VALUES ('00000000-0000-0000-0000-0000000d0001','mt-trek','Mount Trek','mountain-trekking','Dec run', current_date+5, current_date+8, 4, 'open')$$, 'operations staff creates a departure');
SELECT pg_temp.fail($$INSERT INTO trip_departures (experience_id, experience_title, departure_date, capacity) VALUES ('mt-trek','Mount Trek', current_date-10, 4)$$, 'no departure in the past');
SELECT pg_temp.fail($$INSERT INTO trip_departures (experience_id, experience_title, departure_date, return_date, capacity) VALUES ('mt-trek','Mount Trek', current_date+40, current_date+39, 4)$$, 'return before departure rejected');
SELECT pg_temp.fail($$INSERT INTO trip_departures (experience_id, experience_title, departure_date, capacity) VALUES ('mt-trek','Mount Trek', current_date+40, 0)$$, 'zero capacity rejected');
SELECT pg_temp.fail($$INSERT INTO trip_departures (experience_id, experience_title, departure_date, capacity, status) VALUES ('mt-trek','Mount Trek', current_date+40, 4, 'completed')$$, 'cannot start as completed');
SELECT pg_temp.fail($$DELETE FROM trip_departures$$, 'departures cannot be deleted');
SELECT pg_temp.ok($$INSERT INTO departure_ops_notes (departure_id, notes) VALUES ('00000000-0000-0000-0000-0000000d0001','Private: porters booked')$$, 'operations staff writes private notes');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM trip_departures', 1, 'booking staff can see departures');
SELECT pg_temp.rows('SELECT 1 FROM departure_ops_notes', 0, 'booking staff cannot read private notes');
SELECT pg_temp.fail($$INSERT INTO trip_departures (experience_id, experience_title, departure_date, capacity) VALUES ('mt-trek','Mount Trek', current_date+50, 4)$$, 'booking staff cannot create departures');
SELECT pg_temp.touched($$UPDATE trip_departures SET capacity=9$$, 0, 'booking staff cannot edit departures');
SELECT pg_temp.rows($$SELECT * FROM guides$$, 0, 'booking staff cannot read guides');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM trip_departures', 0, 'enquiry staff cannot see departures');
RESET ROLE;
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.fail($$SELECT * FROM trip_departures$$, 'anon cannot read departures');
SELECT pg_temp.fail($$SELECT * FROM booking_traveller_details$$, 'anon cannot read emergency contacts');
SELECT pg_temp.fail($$SELECT * FROM customers$$, 'anon cannot read customers');
SELECT pg_temp.rows($$SELECT 1 FROM public_departures('mt-trek')$$, 1, 'anon sees the open departure through the public function');
SELECT pg_temp.eq((SELECT remaining FROM public_departures('mt-trek') LIMIT 1), 4, 'public remaining seats');
RESET ROLE;

-- ===== bookings against a departure (requests come from the service role)
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO bookings (id, experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id, special_requirements)
 VALUES ('00000000-0000-0000-0000-0000000b0001','mt-trek','Mount Trek','Amina','Amina@Example.com','+254700000001', current_date+99, 2, '00000000-0000-0000-0000-0000000d0001','Vegetarian');
INSERT INTO bookings (id, experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id)
 VALUES ('00000000-0000-0000-0000-0000000b0002','mt-trek','Mount Trek','Brian','brian@example.com','+254700000002', current_date+5, 2, '00000000-0000-0000-0000-0000000d0001');
INSERT INTO bookings (id, experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id)
 VALUES ('00000000-0000-0000-0000-0000000b0003','mt-trek','Mount Trek','Cleo','cleo@example.com','+254700000003', current_date+5, 3, '00000000-0000-0000-0000-0000000d0001');
INSERT INTO booking_traveller_details (booking_id, emergency_name, emergency_phone, emergency_relation) VALUES ('00000000-0000-0000-0000-0000000b0001','Sam','+254711111111','brother');
SELECT pg_temp.eq((SELECT preferred_date FROM bookings WHERE id='00000000-0000-0000-0000-0000000b0001'), current_date+5, 'the departure date overrides the submitted date');
SELECT pg_temp.fail($$INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id) VALUES ('mt-trek','Mount Trek','X','x@example.com','+254700000009', current_date+5, 5, '00000000-0000-0000-0000-0000000d0001')$$, 'request for more seats than capacity is refused');
SELECT pg_temp.fail($$INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id) VALUES ('other-exp','Other','X','x@example.com','+254700000009', current_date+5, 1, '00000000-0000-0000-0000-0000000d0001')$$, 'departure must belong to the experience');
SELECT pg_temp.ok($$INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests) VALUES ('mt-trek','Mount Trek','Legacy','legacy@example.com','+254700000008', current_date+60, 2)$$, 'legacy request with no departure still works');
SELECT pg_temp.eq((SELECT count(DISTINCT customer_id) FROM bookings WHERE customer_email IN ('Amina@Example.com','legacy@example.com')), 2::bigint, 'customers get stable ids');
RESET ROLE;
SELECT pg_temp.eq((SELECT email_key FROM customers WHERE full_name='Amina'), 'amina@example.com', 'customer email normalised');
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='booking.new' AND user_id='00000000-0000-0000-0000-0000000000b1'), 4::bigint, 'booking staff notified of each new request');
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='booking.new' AND user_id='00000000-0000-0000-0000-0000000000d1'), 0::bigint, 'enquiry staff not notified of bookings');
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='booking.new' AND user_id='00000000-0000-0000-0000-0000000000a1'), 4::bigint, 'owner notified too');

-- ===== confirm: capacity, locking rules, status sync
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0001'$$, 'confirm 2 of 4');
SELECT pg_temp.fail($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0003'$$, 'confirming 3 more would overbook (2+3>4)');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0002'$$, 'confirm the second party (4 of 4)');
SELECT pg_temp.fail($$UPDATE bookings SET departure_id=NULL WHERE id='00000000-0000-0000-0000-0000000b0001'$$, 'departure link cannot be changed by staff');
SELECT pg_temp.fail($$UPDATE bookings SET preferred_date=current_date+1 WHERE id='00000000-0000-0000-0000-0000000b0001'$$, 'booking date cannot be edited directly');
SELECT pg_temp.fail($$UPDATE bookings SET status='pending' WHERE id='00000000-0000-0000-0000-0000000b0001'$$, 'invalid booking transition refused');
RESET ROLE;
SELECT pg_temp.eq((SELECT status FROM trip_departures WHERE id='00000000-0000-0000-0000-0000000d0001'), 'fully_booked', 'departure became fully booked automatically');
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows($$SELECT 1 FROM public_departures('mt-trek')$$, 0, 'a full departure disappears from the public list');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.fail($$UPDATE trip_departures SET capacity=3 WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'capacity cannot fall below confirmed travellers');
SELECT pg_temp.ok($$UPDATE trip_departures SET capacity=6 WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'capacity can be raised');
SELECT pg_temp.eq((SELECT status FROM trip_departures WHERE id='00000000-0000-0000-0000-0000000d0001'), 'open', 'raising capacity reopens it');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.fail($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0003'$$, '4 + 3 > 6 still refused');
SELECT pg_temp.ok($$UPDATE bookings SET status='cancelled' WHERE id='00000000-0000-0000-0000-0000000b0002'$$, 'cancel a confirmed booking');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0003'$$, 'cancelled seats are available again (2 + 3 <= 6)');
RESET ROLE;

-- ===== manifest and emergency contacts
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.rows($$SELECT 1 FROM departure_manifest('00000000-0000-0000-0000-0000000d0001')$$, 3, 'operations staff see the manifest (3 bookings)');
SELECT pg_temp.eq((SELECT emergency_name FROM departure_manifest('00000000-0000-0000-0000-0000000d0001') WHERE reference IS NOT NULL AND customer_name='Amina'), 'Sam', 'operations staff see emergency contacts');
SELECT pg_temp.rows('SELECT 1 FROM booking_traveller_details', 1, 'operations staff can read emergency contacts directly');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows($$SELECT 1 FROM departure_manifest('00000000-0000-0000-0000-0000000d0001')$$, 3, 'booking staff see the manifest');
SELECT pg_temp.eq((SELECT emergency_name FROM departure_manifest('00000000-0000-0000-0000-0000000d0001') WHERE customer_name='Amina'), NULL::text, 'booking staff do NOT see emergency contacts');
SELECT pg_temp.eq((SELECT special_requirements FROM departure_manifest('00000000-0000-0000-0000-0000000d0001') WHERE customer_name='Amina'), 'Vegetarian', 'special requirements are visible to booking staff');
SELECT pg_temp.rows('SELECT 1 FROM booking_traveller_details', 0, 'booking staff cannot read emergency contacts directly');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d1','authenticated');
SELECT pg_temp.rows($$SELECT 1 FROM departure_manifest('00000000-0000-0000-0000-0000000d0001')$$, 0, 'enquiry staff get no manifest');
RESET ROLE;

-- ===== reschedule moves bookings with the departure
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$UPDATE trip_departures SET departure_date=current_date+6, return_date=current_date+9 WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'departure rescheduled');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM bookings WHERE departure_id='00000000-0000-0000-0000-0000000d0001' AND status IN ('pending','confirmed') AND preferred_date <> current_date+6), 0::bigint, 'live bookings follow the new date');

-- ===== status workflow
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.fail($$UPDATE trip_departures SET status='preparation' WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'open -> preparation is not a valid move');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'open -> confirmed');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='preparation' WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'confirmed -> preparation');
SELECT pg_temp.fail($$UPDATE trip_departures SET status='in_progress' WHERE id='00000000-0000-0000-0000-0000000d0001'$$, 'cannot start before the departure date');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0003'$$, 're-saving a confirmed booking is harmless');
RESET ROLE;

-- second departure that runs today: full lifecycle to completed
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
INSERT INTO trip_departures (id, experience_id, experience_title, activity_category, departure_date, capacity, status) VALUES ('00000000-0000-0000-0000-0000000d0002','mt-trek','Mount Trek','mountain-trekking', current_date, 5, 'open');
RESET ROLE;
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO bookings (id, experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id) VALUES ('00000000-0000-0000-0000-0000000b0004','mt-trek','Mount Trek','Dee','dee@example.com','+254700000004', current_date, 2, '00000000-0000-0000-0000-0000000d0002');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.ok($$UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000b0004'$$, 'confirm on departure 2');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='confirmed' WHERE id='00000000-0000-0000-0000-0000000d0002'$$, 'departure 2 confirmed');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='preparation' WHERE id='00000000-0000-0000-0000-0000000d0002'$$, 'departure 2 in preparation');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='in_progress' WHERE id='00000000-0000-0000-0000-0000000d0002'$$, 'departure 2 in progress (its date is today)');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='completed' WHERE id='00000000-0000-0000-0000-0000000d0002'$$, 'departure 2 completed');
SELECT pg_temp.fail($$UPDATE trip_departures SET capacity=9 WHERE id='00000000-0000-0000-0000-0000000d0002'$$, 'a completed departure is frozen');
SELECT pg_temp.fail($$UPDATE trip_departures SET status='open' WHERE id='00000000-0000-0000-0000-0000000d0002'$$, 'completed is final');
RESET ROLE;
SELECT pg_temp.eq((SELECT status FROM bookings WHERE id='00000000-0000-0000-0000-0000000b0004'), 'completed', 'confirmed bookings are completed with the departure');

-- ===== guides and assignments
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.fail($$INSERT INTO guides (id, kind, full_name) VALUES ('00000000-0000-0000-0000-00000000a001','external','Ops-made')$$, 'operations staff cannot create guides (owner only)');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.ok($$INSERT INTO guides (id, kind, full_name, phone, certifications) VALUES ('00000000-0000-0000-0000-00000000a001','external','Kamau Guide','+254722000001','WFR')$$, 'owner adds an external guide (no login)');
SELECT pg_temp.ok($$INSERT INTO guides (id, kind, staff_user_id, full_name) VALUES ('00000000-0000-0000-0000-00000000a002','internal','00000000-0000-0000-0000-0000000000f1','Lead Staff')$$, 'owner links an internal guide to a team member');
SELECT pg_temp.fail($$INSERT INTO guides (kind, staff_user_id, full_name) VALUES ('internal','00000000-0000-0000-0000-0000000000e1','Not staff')$$, 'internal guide must be a team member');
SELECT pg_temp.fail($$INSERT INTO guides (kind, staff_user_id, full_name) VALUES ('external','00000000-0000-0000-0000-0000000000f1','Bad link')$$, 'external guide cannot carry a staff user');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM guides', 2, 'operations staff read guides');
SELECT pg_temp.ok($$INSERT INTO departure_assignments (id, departure_id, guide_id, role) VALUES ('00000000-0000-0000-0000-0000000e0001','00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-00000000a001','leader')$$, 'assign a trip leader');
SELECT pg_temp.fail($$INSERT INTO departure_assignments (departure_id, guide_id, role) VALUES ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-00000000a002','leader')$$, 'only one active leader');
SELECT pg_temp.fail($$INSERT INTO departure_assignments (departure_id, guide_id, role) VALUES ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-00000000a001','support')$$, 'same guide cannot be added twice');
SELECT pg_temp.ok($$INSERT INTO departure_assignments (id, departure_id, guide_id, role) VALUES ('00000000-0000-0000-0000-0000000e0002','00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-00000000a002','guide')$$, 'assign a second guide');
SELECT pg_temp.fail($$INSERT INTO departure_assignments (departure_id, guide_id, role) VALUES ('00000000-0000-0000-0000-0000000d0002','00000000-0000-0000-0000-00000000a002','guide')$$, 'cannot assign to a completed departure');
SELECT pg_temp.rows($$SELECT 1 FROM guide_conflicts('00000000-0000-0000-0000-00000000a001', current_date+6, current_date+7, NULL)$$, 1, 'conflict warning lists overlapping departures');
SELECT pg_temp.rows($$SELECT 1 FROM guide_conflicts('00000000-0000-0000-0000-00000000a001', current_date+6, current_date+7, '00000000-0000-0000-0000-0000000d0001')$$, 0, 'conflict check can exclude the departure itself');
SELECT pg_temp.ok($$UPDATE departure_assignments SET removed_at=now() WHERE id='00000000-0000-0000-0000-0000000e0001'$$, 'remove an assignment (kept as history)');
SELECT pg_temp.fail($$UPDATE departure_assignments SET note='edit history' WHERE id='00000000-0000-0000-0000-0000000e0001'$$, 'removed assignment is frozen');
SELECT pg_temp.fail($$DELETE FROM departure_assignments$$, 'assignments cannot be deleted');
SELECT pg_temp.ok($$INSERT INTO departure_assignments (departure_id, guide_id, role) VALUES ('00000000-0000-0000-0000-0000000d0001','00000000-0000-0000-0000-00000000a001','leader')$$, 'the removed guide can be assigned again; history is kept');
SELECT pg_temp.rows('SELECT 1 FROM departure_assignments', 3, 'assignment history keeps removed rows');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM departure_assignments', 0, 'booking staff cannot read assignments');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='departure.assignment' AND dedupe_key LIKE 'assign-me:%' AND user_id='00000000-0000-0000-0000-0000000000f1'), 1::bigint, 'internal guide is notified of their assignment');

-- ===== itinerary
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$INSERT INTO departure_itinerary_items (departure_id, day_number, on_date, title, location, start_time, instructions) VALUES ('00000000-0000-0000-0000-0000000d0001',1,current_date+6,'Gate to camp','Sirimon Gate','08:00','Bring ID')$$, 'add an itinerary item');
SELECT pg_temp.fail($$INSERT INTO departure_itinerary_items (departure_id, day_number, title) VALUES ('00000000-0000-0000-0000-0000000d0001',0,'Day zero')$$, 'day number must be 1 or more');
SELECT pg_temp.fail($$INSERT INTO departure_itinerary_items (departure_id, day_number, title) VALUES ('00000000-0000-0000-0000-0000000d0002',1,'Too late')$$, 'itinerary of a completed departure is frozen');
SELECT pg_temp.rows('SELECT 1 FROM departure_itinerary_items', 1, 'operations staff read the itinerary');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM departure_itinerary_items', 0, 'booking staff do not see internal itinerary records');
RESET ROLE;

-- ===== checklists
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$SELECT init_departure_checklist('00000000-0000-0000-0000-0000000d0001')$$, 'create the checklist from the template');
SELECT pg_temp.eq((SELECT count(*) FROM departure_tasks WHERE label LIKE 'Altitude-sickness%'), 1::bigint, 'mountain departure gets mountain safety items');
SELECT pg_temp.eq((SELECT count(*) FROM departure_tasks WHERE label LIKE 'Helmets, headlamps%'), 0::bigint, 'and not caving items');
SELECT pg_temp.eq((SELECT init_departure_checklist('00000000-0000-0000-0000-0000000d0001')), 0, 'creating it again adds nothing');
SELECT pg_temp.ok($$UPDATE departure_tasks SET is_done=true, note='Booked with Kenya Roadways' WHERE label='Transport confirmed'$$, 'mark a task done with a note');
SELECT pg_temp.eq((SELECT done_by_name FROM departure_tasks WHERE label='Transport confirmed'), 'Ops', 'the task records who completed it');
SELECT pg_temp.ok($$INSERT INTO departure_tasks (departure_id, label, grp, sort_order) VALUES ('00000000-0000-0000-0000-0000000d0001','Porter payment arranged','preparation', 99)$$, 'add a custom task');
SELECT pg_temp.eq((SELECT is_done FROM departure_tasks WHERE label='Porter payment arranged'), false, 'a new task always starts not done');
SELECT pg_temp.ok($$UPDATE departure_tasks SET is_done=false WHERE label='Transport confirmed'$$, 'undo a task');
SELECT pg_temp.eq((SELECT done_by FROM departure_tasks WHERE label='Transport confirmed'), NULL::uuid, 'undoing clears the completer');
SELECT pg_temp.fail($$UPDATE departure_tasks SET done_by='00000000-0000-0000-0000-0000000000a1' WHERE label='Transport confirmed'$$, 'staff cannot forge who completed a task');
SELECT pg_temp.fail($$DELETE FROM checklist_template_items$$, 'staff cannot delete templates');
SELECT pg_temp.fail($$INSERT INTO checklist_template_items (label) VALUES ('Staff-added template')$$, 'only the owner edits templates');
SELECT pg_temp.rows($$SELECT 1 FROM departures_overview() WHERE tasks_total > 8 AND tasks_done = 0$$, 1, 'overview shows task progress');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.fail($$SELECT init_departure_checklist('00000000-0000-0000-0000-0000000d0001')$$, 'booking staff cannot create checklists');
SELECT pg_temp.rows('SELECT 1 FROM departure_tasks', 0, 'booking staff cannot read tasks');
SELECT pg_temp.eq((SELECT leader_name FROM departures_overview() LIMIT 1), NULL::text, 'booking staff do not get guide names from the overview');
RESET ROLE;

-- ===== notifications
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$SELECT generate_ops_reminders()$$, 'generate reminders');
SELECT pg_temp.ok($$SELECT generate_ops_reminders()$$, 'generate reminders again');
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='departure.approaching' AND user_id='00000000-0000-0000-0000-0000000000c1'), 1::bigint, 'approaching reminder is created once (de-duplicated)');
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='departure.preparation' AND user_id='00000000-0000-0000-0000-0000000000c1'), 1::bigint, 'outstanding preparation reminder is created once');
SELECT pg_temp.rows('SELECT 1 FROM notifications', (SELECT count(*)::int FROM notifications WHERE user_id='00000000-0000-0000-0000-0000000000c1'), 'a user reads only their own notifications');
SELECT pg_temp.ok($$UPDATE notifications SET read_at='2000-01-01' WHERE kind='departure.approaching'$$, 'a user can mark their own notification read');
SELECT pg_temp.eq((SELECT read_at > now() - interval '1 minute' FROM notifications WHERE kind='departure.approaching' AND user_id='00000000-0000-0000-0000-0000000000c1'), true, 'read time cannot be back-dated');
SELECT pg_temp.ok($$UPDATE notifications SET read_at=NULL WHERE kind='departure.approaching'$$, 'attempt to un-read');
SELECT pg_temp.eq((SELECT read_at IS NOT NULL FROM notifications WHERE kind='departure.approaching' AND user_id='00000000-0000-0000-0000-0000000000c1'), true, 'a read notification stays read');
SELECT pg_temp.fail($$INSERT INTO notifications (user_id, kind, title) VALUES ('00000000-0000-0000-0000-0000000000a1','x','forged')$$, 'users cannot create notifications');
SELECT pg_temp.fail($$UPDATE notifications SET title='edited'$$, 'users cannot edit notification text');
SELECT pg_temp.touched($$UPDATE notifications SET read_at=now() WHERE user_id='00000000-0000-0000-0000-0000000000a1'$$, 0, 'users cannot touch someone else''s notifications');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.eq((SELECT generate_ops_reminders()), 0, 'booking staff cannot trigger ops reminders');
RESET ROLE;

-- departure cancellation tells booking staff
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
INSERT INTO trip_departures (id, experience_id, experience_title, departure_date, capacity, status) VALUES ('00000000-0000-0000-0000-0000000d0003','mt-trek','Mount Trek', current_date+90, 5, 'open');
RESET ROLE;
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO bookings (experience_id, experience_title, customer_name, customer_email, customer_phone, preferred_date, guests, departure_id) VALUES ('mt-trek','Mount Trek','Eve','eve@example.com','+254700000005', current_date+90, 1, '00000000-0000-0000-0000-0000000d0003');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.ok($$UPDATE trip_departures SET status='cancelled', cancelled_reason='Weather' WHERE id='00000000-0000-0000-0000-0000000d0003'$$, 'cancel a departure');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='departure.cancelled' AND user_id='00000000-0000-0000-0000-0000000000b1'), 1::bigint, 'booking staff are told bookings need contacting');
SELECT pg_temp.eq((SELECT count(*) FROM bookings WHERE departure_id='00000000-0000-0000-0000-0000000d0003' AND status='pending'), 1::bigint, 'bookings are not silently cancelled');
SELECT pg_temp.eq((SELECT count(*) FROM audit_log WHERE action IN ('departure.created','departure.status','departure.updated','departure.assigned','departure.unassigned','departure.task','guide.created','departure.itinerary')), (SELECT count(*) FROM audit_log WHERE action IN ('departure.created','departure.status','departure.updated','departure.assigned','departure.unassigned','departure.task','guide.created','departure.itinerary')), 'audit query runs');
SELECT pg_temp.eq((SELECT count(DISTINCT action) FROM audit_log WHERE action IN ('departure.created','departure.status','departure.updated','departure.assigned','departure.unassigned','departure.task','guide.created','departure.itinerary')), 8::bigint, 'all operation changes are audited');

-- ===== staff invitations
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO staff_invitations (id, email, full_name, preset, can_manage_operations, invited_by, user_id) VALUES ('00000000-0000-0000-0000-0000000f0001','new@t.invalid','New Person','operations',true,'00000000-0000-0000-0000-0000000000a1','00000000-0000-0000-0000-0000000000e1');
SELECT pg_temp.fail($$INSERT INTO staff_invitations (email, full_name) VALUES ('new@t.invalid','Dup')$$, 'only one pending invitation per email');
SELECT pg_temp.fail($$INSERT INTO staff_invitations (email, full_name) VALUES ('Mixed@T.invalid','Upper')$$, 'invitation emails must be normalised');
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_operations) VALUES ('00000000-0000-0000-0000-0000000000e1','staff','New Person', true);
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM notifications WHERE kind='staff.invited'), 1::bigint, 'owner is notified of an invitation (once, not twice)');
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.eq((SELECT state FROM invitations_overview() WHERE email='new@t.invalid'), 'pending', 'owner sees the invitation as pending');
SELECT pg_temp.fail($$INSERT INTO staff_invitations (email, full_name) VALUES ('x@t.invalid','Browser insert')$$, 'owner cannot insert invitations from the browser');
SELECT pg_temp.fail($$UPDATE staff_invitations SET status='accepted'$$, 'owner cannot edit invitations from the browser');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM invitations_overview()', 0, 'staff cannot list invitations');
SELECT pg_temp.rows('SELECT 1 FROM staff_invitations', 0, 'staff cannot read the invitations table');
RESET ROLE;
UPDATE staff_invitations SET expires_at = now() - interval '1 day';
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.eq((SELECT state FROM invitations_overview() WHERE email='new@t.invalid'), 'expired', 'an unaccepted invitation past its window shows as expired');
RESET ROLE;
UPDATE auth.users SET last_sign_in_at = now() WHERE id='00000000-0000-0000-0000-0000000000e1';
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.eq((SELECT state FROM invitations_overview() WHERE email='new@t.invalid'), 'accepted', 'signing in marks it accepted');
RESET ROLE;
SELECT pg_temp.as_user('', 'service_role');
UPDATE staff_invitations SET status='cancelled';
INSERT INTO staff_invitations (email, full_name) VALUES ('new@t.invalid','Second invite after cancel');
RESET ROLE;
SELECT pg_temp.eq((SELECT count(*) FROM audit_log WHERE action LIKE 'invitation.%'), 3::bigint, 'invitation lifecycle is audited');

-- ===== permissions cannot be self-granted
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c1','authenticated');
SELECT pg_temp.touched($$UPDATE staff_profiles SET can_manage_bookings=true, can_manage_shop=true WHERE user_id='00000000-0000-0000-0000-0000000000c1'$$, 0, 'operations staff cannot grant themselves more');
SELECT pg_temp.fail($$INSERT INTO staff_profiles (user_id, role, display_name) VALUES ('00000000-0000-0000-0000-0000000000d1','owner','Sneaky')$$, 'staff cannot create profiles');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.ok($$UPDATE staff_profiles SET can_manage_operations=false WHERE user_id='00000000-0000-0000-0000-0000000000f1'$$, 'owner edits permissions');
SELECT pg_temp.fail($$UPDATE staff_profiles SET role='staff', is_active=false WHERE user_id='00000000-0000-0000-0000-0000000000a1'$$, 'the last owner cannot be demoted');
RESET ROLE;
SELECT pg_temp.eq((SELECT detail->>'operations' FROM audit_log WHERE action='team.permissions' ORDER BY id DESC LIMIT 1), 'false', 'permission changes (incl. operations) are audited');
ROLLBACK;
