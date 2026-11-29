#!/usr/bin/env bash
# Two parallel sessions race to confirm bookings into the last seats of one departure.
# Run on a LOCAL scratch database built from local_shim.sql + all migrations. COMMITS data (use a throwaway DB).
# Usage: DB=riftora_fresh ./concurrency_test.sh
set -u
DB=${DB:-riftora_fresh}
OUT=$(mktemp -d)
P="psql -q -t -A -d $DB -v ON_ERROR_STOP=1"
$P <<'SQL'
INSERT INTO auth.users (id,email) VALUES ('00000000-0000-0000-0000-0000000000aa','c@t.invalid') ON CONFLICT DO NOTHING;
INSERT INTO staff_profiles (user_id,role,display_name) VALUES ('00000000-0000-0000-0000-0000000000aa','owner','Conc') ON CONFLICT DO NOTHING;
INSERT INTO experiences (id,title,status,booking_mode,description,category_slug) VALUES ('conc-x','Conc','draft','both','d','mountain-trekking') ON CONFLICT DO NOTHING;
UPDATE experiences SET status='published' WHERE id='conc-x';
DELETE FROM bookings WHERE experience_id='conc-x';
DELETE FROM trip_departures WHERE experience_id='conc-x' AND false;
INSERT INTO trip_departures (id,experience_id,experience_title,name,departure_date,capacity,status)
 VALUES ('00000000-0000-0000-0000-00000000c0c0','conc-x','Conc','Race',current_date+30,3,'open') ON CONFLICT (id) DO UPDATE SET capacity=3;
INSERT INTO bookings (id,experience_id,experience_title,customer_name,customer_email,customer_phone,preferred_date,guests,departure_id) VALUES
 ('00000000-0000-0000-0000-00000000c001','conc-x','Conc','A','a@t.invalid','0700000001',current_date+30,2,'00000000-0000-0000-0000-00000000c0c0'),
 ('00000000-0000-0000-0000-00000000c002','conc-x','Conc','B','b@t.invalid','0700000002',current_date+30,2,'00000000-0000-0000-0000-00000000c0c0');
SQL
# Session A confirms then holds its transaction open for 3s before commit.
( $P <<'SQL'
BEGIN;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000aa',true);
SET LOCAL ROLE authenticated;
UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-00000000c001';
SELECT pg_sleep(3);
COMMIT;
SQL
) > "$OUT/a.out" 2>&1 &
sleep 1
START=$(date +%s)
$P <<'SQL' > "$OUT/b.out" 2>&1
BEGIN;
SELECT set_config('request.jwt.claim.sub','00000000-0000-0000-0000-0000000000aa',true);
SET LOCAL ROLE authenticated;
UPDATE bookings SET status='confirmed' WHERE id='00000000-0000-0000-0000-00000000c002';
COMMIT;
SQL
END=$(date +%s); wait
WAITED=$((END-START))
CONF=$($P -c "SELECT count(*) FROM bookings WHERE departure_id='00000000-0000-0000-0000-00000000c0c0' AND status='confirmed'")
GUESTS=$($P -c "SELECT coalesce(sum(guests),0) FROM bookings WHERE departure_id='00000000-0000-0000-0000-00000000c0c0' AND status='confirmed'")
fail=0
grep -qiE "seat|capacity|full" "$OUT/b.out" && echo "PASS  B was rejected: $(grep -iE "seat|capacity|full" "$OUT/b.out" | head -1)" || { echo "FAIL  B was not rejected"; fail=1; }
[ "$WAITED" -ge 1 ] && echo "PASS  B waited on A's lock (${WAITED}s)" || { echo "FAIL  B did not wait"; fail=1; }
[ "$CONF" = "1" ] && [ "$GUESTS" -le 3 ] && echo "PASS  exactly one confirmed, $GUESTS of 3 seats used" || { echo "FAIL  confirmed=$CONF guests=$GUESTS"; fail=1; }
exit $fail
