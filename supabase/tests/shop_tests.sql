-- Shop: products, orders, payments, permission. Run after local_shim.sql and all migrations on a LOCAL database. Rolls back.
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
 ('00000000-0000-0000-0000-0000000000c5','s@t.invalid');
INSERT INTO staff_profiles (user_id, role, display_name) VALUES ('00000000-0000-0000-0000-0000000000a1','owner','Olive');
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_bookings) VALUES ('00000000-0000-0000-0000-0000000000b1','staff','Bo',true);
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_shop) VALUES ('00000000-0000-0000-0000-0000000000c5','staff','Shay',true);

-- ===== products
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c5','authenticated');
SELECT pg_temp.ok($$INSERT INTO products (id, name) VALUES ('draft-item','Draft Item')$$, 'shop staff creates a draft product');
SELECT pg_temp.fail($$UPDATE products SET status='published' WHERE id='draft-item'$$, 'publishing needs price and category');
SELECT pg_temp.ok($$UPDATE products SET price=1500, category_id='beach-sea', stock=5 WHERE id='draft-item'$$, 'shop staff completes fields');
SELECT pg_temp.ok($$UPDATE products SET status='published' WHERE id='draft-item'$$, 'shop staff publishes');
SELECT pg_temp.fail($$INSERT INTO products (id, name, price) VALUES ('Bad Id','x',10)$$, 'bad id rejected');
SELECT pg_temp.fail($$INSERT INTO products (id, name, price) VALUES ('neg','x',-5)$$, 'negative price rejected');
SELECT pg_temp.fail($$UPDATE products SET stock=-1 WHERE id='draft-item'$$, 'negative stock rejected');
SELECT pg_temp.fail($$UPDATE products SET image_url='http://x.invalid/a.jpg' WHERE id='draft-item'$$, 'non-https image rejected');
SELECT pg_temp.fail($$DELETE FROM products WHERE id='draft-item'$$, 'products cannot be deleted');
SELECT pg_temp.ok($$INSERT INTO products (id, name, price, category_id) VALUES ('hidden-item','Hidden',100,'beach-sea')$$, 'second draft');
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.fail($$INSERT INTO products (id, name) VALUES ('x-by-booking','x')$$, 'booking staff cannot add products');
SELECT pg_temp.rows('SELECT id FROM products', 1, 'booking staff sees only the published product');
RESET ROLE;

SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows('SELECT id FROM products', 1, 'anon sees only published products');
SELECT pg_temp.eq((SELECT array_length(unpublished_product_ids(),1)), 1, 'anon gets ids of unpublished products');
SELECT pg_temp.fail($$INSERT INTO products (id, name) VALUES ('anon-add','x')$$, 'anon cannot add products');
SELECT pg_temp.fail($$SELECT * FROM shop_orders$$, 'anon cannot read orders');
SELECT pg_temp.fail($$SELECT * FROM payments$$, 'anon cannot read payments');
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c5','authenticated');
SELECT pg_temp.ok($$UPDATE products SET status='archived' WHERE id='draft-item'$$, 'shop staff archives (removes) a product');
RESET ROLE;
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.rows('SELECT id FROM products', 0, 'archived product is hidden from anon');
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE action='product.status') THEN RAISE EXCEPTION 'FAIL audit product.status'; END IF;
  RAISE NOTICE 'PASS  product status change is audited';
END $$;

-- ===== orders and payments (created by the service role, as the functions do)
SELECT pg_temp.as_user('', 'service_role');
SELECT pg_temp.ok($$UPDATE products SET stock = stock WHERE false$$, 'service role can touch stock only');
RESET ROLE;
UPDATE products SET status='published' WHERE id='draft-item';
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO shop_orders (id, customer_name, customer_email, subtotal, currency, payment_method, status, fulfilment_status)
  VALUES ('00000000-0000-0000-0000-00000000f001','Cust','c@t.invalid',3000,'KES','mpesa','paid','delivered');
SELECT pg_temp.eq((SELECT status FROM shop_orders), 'awaiting_payment', 'a new order always starts awaiting payment');
SELECT pg_temp.eq((SELECT fulfilment_status FROM shop_orders), 'new', 'a new order always starts as new');
SELECT pg_temp.ok($$SELECT 1 FROM shop_orders WHERE reference ~ '^ORD-[A-Z2-9]{8}$'$$, 'reference generated');
INSERT INTO shop_order_items (order_id, product_id, name, unit_price, qty) VALUES ('00000000-0000-0000-0000-00000000f001','draft-item','Draft Item',1500,2);
INSERT INTO payments (id, order_id, provider, amount, currency, provider_ref) VALUES ('00000000-0000-0000-0000-00000000f101','00000000-0000-0000-0000-00000000f001','mpesa',3000,'KES','ws_CO_1');
SELECT pg_temp.fail($$INSERT INTO payments (order_id, provider, amount, currency, provider_ref) VALUES ('00000000-0000-0000-0000-00000000f001','mpesa',3000,'KES','ws_CO_1')$$, 'provider reference is unique');
SELECT pg_temp.ok($$UPDATE payments SET provider_ref='ws_CO_1b' WHERE id='00000000-0000-0000-0000-00000000f101'$$, 'service role can record the provider reference');
SELECT pg_temp.fail($$UPDATE payments SET status='succeeded' WHERE id='00000000-0000-0000-0000-00000000f101'$$, 'service role cannot set payment status directly');
UPDATE payments SET provider_ref='ws_CO_1' WHERE id='00000000-0000-0000-0000-00000000f101';
RESET ROLE;

SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c5','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM shop_orders', 1, 'shop staff reads orders');
SELECT pg_temp.rows('SELECT 1 FROM shop_order_items', 1, 'shop staff reads order items');
SELECT pg_temp.rows('SELECT 1 FROM payments', 1, 'shop staff reads payments');
SELECT pg_temp.fail($$UPDATE shop_orders SET subtotal=1$$, 'staff cannot change the amount');
SELECT pg_temp.fail($$UPDATE shop_orders SET status='paid'$$, 'staff cannot mark an order paid');
SELECT pg_temp.fail($$UPDATE payments SET status='succeeded'$$, 'staff cannot edit payments');
SELECT pg_temp.fail($$INSERT INTO shop_orders (customer_name, customer_email, subtotal, currency, payment_method) VALUES ('x','x@t.invalid',5,'KES','card')$$, 'staff cannot create orders');
SELECT pg_temp.fail($$DELETE FROM shop_orders$$, 'staff cannot delete orders');
SELECT pg_temp.fail($$SELECT mark_order_paid('00000000-0000-0000-0000-00000000f101','X','0','ok')$$, 'staff cannot call mark_order_paid');
SELECT pg_temp.fail($$UPDATE shop_orders SET fulfilment_status='packed'$$, 'cannot pack an unpaid order');
SELECT pg_temp.ok($$UPDATE shop_orders SET staff_note='Call before delivery'$$, 'staff can add a note');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows('SELECT 1 FROM shop_orders', 0, 'staff without shop permission sees no orders');
SELECT pg_temp.rows('SELECT 1 FROM payments', 0, 'non-shop staff sees no payments');
RESET ROLE;
SELECT pg_temp.as_user('', 'anon');
SELECT pg_temp.fail($$SELECT mark_order_paid('00000000-0000-0000-0000-00000000f101','X','0','ok')$$, 'anon cannot call mark_order_paid');
RESET ROLE;

-- ===== applying a payment result
SELECT pg_temp.as_user('', 'service_role');
SELECT pg_temp.eq((SELECT mark_order_paid('00000000-0000-0000-0000-00000000f101','QWE123','0','Success')), true, 'mark_order_paid succeeds');
SELECT pg_temp.eq((SELECT mark_order_paid('00000000-0000-0000-0000-00000000f101','QWE123','0','Success')), true, 'mark_order_paid is idempotent');
SELECT pg_temp.eq((SELECT stock FROM products WHERE id='draft-item'), 3, 'stock reduced once (5 - 2), not twice');
SELECT pg_temp.eq((SELECT status FROM shop_orders), 'paid', 'order is paid');
SELECT pg_temp.eq((SELECT mark_payment_failed('00000000-0000-0000-0000-00000000f101','failed','1','late')), false, 'a success is never overwritten by a failure');
SELECT pg_temp.eq((SELECT mark_order_paid('00000000-0000-0000-0000-00000000ffff','x','0','x')), false, 'unknown payment returns false');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c5','authenticated');
SELECT pg_temp.ok($$UPDATE shop_orders SET fulfilment_status='packed'$$, 'paid order can be packed');
SELECT pg_temp.ok($$UPDATE shop_orders SET fulfilment_status='dispatched'$$, 'then dispatched');
RESET ROLE;

-- failure path
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO shop_orders (id, customer_name, customer_email, subtotal, currency, payment_method) VALUES ('00000000-0000-0000-0000-00000000f002','C2','c2@t.invalid',1500,'KES','mpesa');
INSERT INTO payments (id, order_id, provider, amount, currency, provider_ref) VALUES ('00000000-0000-0000-0000-00000000f102','00000000-0000-0000-0000-00000000f002','mpesa',1500,'KES','ws_CO_2');
SELECT pg_temp.eq((SELECT mark_payment_failed('00000000-0000-0000-0000-00000000f102','cancelled','1032','Cancelled by user')), true, 'failure recorded');
SELECT pg_temp.eq((SELECT status FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f002'), 'payment_failed', 'order marked payment_failed');
SELECT pg_temp.eq((SELECT stock FROM products WHERE id='draft-item'), 3, 'failed payment does not change stock');
RESET ROLE;

-- ===== permission rules
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c5','authenticated');
SELECT pg_temp.touched($$UPDATE staff_profiles SET can_manage_shop=false WHERE user_id='00000000-0000-0000-0000-0000000000c5'$$, 0, 'staff cannot change their own permissions');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.ok($$UPDATE staff_profiles SET can_manage_shop=true WHERE user_id='00000000-0000-0000-0000-0000000000b1'$$, 'owner grants shop permission');
SELECT pg_temp.eq((SELECT has_permission('shop')), true, 'owner always has shop permission');
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE action='team.permissions' AND detail->>'shop' = 'true') THEN RAISE EXCEPTION 'FAIL audit shop permission'; END IF;
  RAISE NOTICE 'PASS  shop permission change is audited';
END $$;
-- ===== M-Pesa code claims (migration 6)
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO shop_orders (id, customer_name, customer_email, subtotal, currency, payment_method) VALUES
 ('00000000-0000-0000-0000-00000000f003','C3','c3@t.invalid',900,'KES','mpesa'),
 ('00000000-0000-0000-0000-00000000f004','C4','c4@t.invalid',700,'KES','mpesa'),
 ('00000000-0000-0000-0000-00000000f005','C5','c5@t.invalid',500,'KES','card');
INSERT INTO payments (id, order_id, provider, amount, currency, provider_ref) VALUES
 ('00000000-0000-0000-0000-00000000f103','00000000-0000-0000-0000-00000000f003','mpesa',900,'KES','ws_CO_3');
SELECT pg_temp.eq((SELECT submit_payment_claim((SELECT reference FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f003'),'c3@t.invalid','bad')), 'not_found', 'malformed code is refused');
SELECT pg_temp.eq((SELECT submit_payment_claim((SELECT reference FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f003'),'WRONG@t.invalid','QGH7XYZ123')), 'not_found', 'wrong email looks like no order');
SELECT pg_temp.eq((SELECT submit_payment_claim((SELECT reference FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f005'),'c5@t.invalid','QGH7XYZ999')), 'not_found', 'card orders take no M-Pesa code');
SELECT pg_temp.eq((SELECT submit_payment_claim((SELECT reference FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f003'),'C3@T.invalid','qgh7xyz123')), 'pending', 'valid claim is queued (case-insensitive)');
SELECT pg_temp.eq((SELECT status FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f003'), 'awaiting_payment', 'a claim never marks the order paid');
SELECT pg_temp.eq((SELECT submit_payment_claim((SELECT reference FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f004'),'c4@t.invalid','QGH7XYZ123')), 'in_use', 'one code cannot be claimed by two orders');
SELECT pg_temp.fail($$SELECT review_payment_claim((SELECT id FROM payment_claims LIMIT 1), true)$$, 'service role is not staff, cannot review');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000b1','authenticated');
SELECT pg_temp.rows($$SELECT 1 FROM payment_claims$$, 1, 'shop staff can read claims');
SELECT pg_temp.fail($$UPDATE payment_claims SET status='verified'$$, 'staff cannot edit claims directly');
SELECT pg_temp.fail($$INSERT INTO payment_claims (order_id, code) VALUES ('00000000-0000-0000-0000-00000000f004','ABCDEFGH12')$$, 'staff cannot insert claims directly');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.eq((SELECT review_payment_claim((SELECT id FROM payment_claims LIMIT 1), true) IS NOT NULL), true, 'staff confirms the claim');
SELECT pg_temp.eq((SELECT status FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f003'), 'paid', 'confirmed claim marks the order paid');
SELECT pg_temp.eq((SELECT receipt FROM payments WHERE id='00000000-0000-0000-0000-00000000f103'), 'QGH7XYZ123', 'receipt recorded on the payment');
SELECT pg_temp.fail($$SELECT review_payment_claim((SELECT id FROM payment_claims LIMIT 1), false)$$, 'a reviewed claim cannot be reviewed again');
RESET ROLE;
SELECT pg_temp.as_user('', 'service_role');
SELECT pg_temp.eq((SELECT submit_payment_claim((SELECT reference FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f003'),'c3@t.invalid','QGH7XYZ123')), 'paid', 'claiming on an already-paid order answers paid');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000c5','authenticated');
SELECT pg_temp.fail($$SELECT review_payment_claim(gen_random_uuid(), true)$$, 'unknown claim is refused');
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE action='order.claim_verified') THEN RAISE EXCEPTION 'FAIL audit claim'; END IF;
  RAISE NOTICE 'PASS  claim confirmation is audited';
END $$;
-- ===== staff manual payment confirmation (migration 7)
SELECT pg_temp.as_user('', 'service_role');
INSERT INTO shop_orders (id, customer_name, customer_email, subtotal, currency, payment_method) VALUES
 ('00000000-0000-0000-0000-00000000f006','C6','c6@t.invalid',800,'KES','mpesa'),
 ('00000000-0000-0000-0000-00000000f007','C7','c7@t.invalid',800,'KES','card');
INSERT INTO payments (id, order_id, provider, amount, currency, provider_ref) VALUES
 ('00000000-0000-0000-0000-00000000f106','00000000-0000-0000-0000-00000000f006','mpesa',800,'KES','ws_CO_6'),
 ('00000000-0000-0000-0000-00000000f107','00000000-0000-0000-0000-00000000f007','stripe',800,'KES','cs_test_7');
RESET ROLE;
INSERT INTO auth.users (id, email) VALUES ('00000000-0000-0000-0000-0000000000d9','dee@t.invalid');
INSERT INTO staff_profiles (user_id, role, display_name, can_manage_enquiries) VALUES ('00000000-0000-0000-0000-0000000000d9','staff','Dee',true);
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000d9','authenticated');
SELECT pg_temp.fail($$SELECT staff_mark_order_paid('00000000-0000-0000-0000-00000000f006','QGH7ABC999','x')$$, 'staff without shop permission cannot confirm');
RESET ROLE;
SELECT pg_temp.as_user('00000000-0000-0000-0000-0000000000a1','authenticated');
SELECT pg_temp.fail($$SELECT staff_mark_order_paid('00000000-0000-0000-0000-00000000f006','abc','x')$$, 'a transaction ID is required');
SELECT pg_temp.eq((SELECT staff_mark_order_paid('00000000-0000-0000-0000-00000000f006','qgh7abc999','seen on statement') IS NOT NULL), true, 'staff confirms a verified payment');
SELECT pg_temp.eq((SELECT status FROM shop_orders WHERE id='00000000-0000-0000-0000-00000000f006'), 'paid', 'order is now paid');
SELECT pg_temp.eq((SELECT receipt FROM payments WHERE id='00000000-0000-0000-0000-00000000f106'), 'QGH7ABC999', 'transaction ID stored on the payment');
SELECT pg_temp.fail($$SELECT staff_mark_order_paid('00000000-0000-0000-0000-00000000f006','QGH7ABC999','again')$$, 'cannot confirm twice');
SELECT pg_temp.fail($$SELECT staff_mark_order_paid('00000000-0000-0000-0000-00000000f007','QGH7ABC999','reuse')$$, 'a transaction ID cannot pay two orders');
SELECT pg_temp.eq((SELECT staff_mark_order_paid('00000000-0000-0000-0000-00000000f007','pi_3Test12345','stripe dashboard') IS NOT NULL), true, 'card payment can be confirmed with a Stripe reference');
RESET ROLE;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM audit_log WHERE action='order.payment_confirmed_manually') THEN RAISE EXCEPTION 'FAIL audit manual'; END IF;
  RAISE NOTICE 'PASS  manual confirmation is audited';
END $$;
ROLLBACK;
