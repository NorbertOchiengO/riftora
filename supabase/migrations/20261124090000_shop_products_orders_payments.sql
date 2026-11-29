/*
# RIFTORA: shop products, orders and payments

Adds, without deleting or changing existing data:
1. staff_profiles.can_manage_shop (owners hold every permission).
2. products: the shop catalogue managed from the dashboard. The 27 built-in
   products in src/data/products.js keep working; a row here overrides one of
   them (by id) or adds a new one. Only status = 'published' is public.
3. shop_orders / shop_order_items / payments: written ONLY by the checkout
   Edge Functions (service role). Staff with the shop permission can read them
   and update fulfilment_status and staff_note; nobody can edit amounts or
   payment results from the dashboard.
4. mark_order_paid / mark_payment_failed: the only way a payment result is
   applied (service role only, idempotent). A paid order lowers tracked stock.
5. Storage: shop staff may write under products/ in the existing bucket.

Products are never deleted: "remove" means archive (hidden from the shop).
No payment provider secret is stored in the database.
*/

-- ---------------------------------------------------------------------------
-- Permission
-- ---------------------------------------------------------------------------
ALTER TABLE public.staff_profiles ADD COLUMN IF NOT EXISTS can_manage_shop boolean NOT NULL DEFAULT false;
GRANT INSERT (can_manage_shop) ON public.staff_profiles TO authenticated;
GRANT UPDATE (can_manage_shop) ON public.staff_profiles TO authenticated;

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
            ELSE false END)
  );
$$;

CREATE OR REPLACE FUNCTION public.audit_staff() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit('team.added', 'team', NEW.user_id::text, 'Added ' || coalesce(NEW.display_name, 'a team member') || ' as ' || NEW.role);
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.log_audit('team.removed', 'team', OLD.user_id::text, 'Removed ' || coalesce(OLD.display_name, 'a team member'));
  ELSIF (NEW.role, NEW.is_active, NEW.can_manage_bookings, NEW.can_manage_enquiries, NEW.can_manage_experiences, NEW.can_manage_shop)
        IS DISTINCT FROM (OLD.role, OLD.is_active, OLD.can_manage_bookings, OLD.can_manage_enquiries, OLD.can_manage_experiences, OLD.can_manage_shop) THEN
    PERFORM public.log_audit('team.permissions', 'team', NEW.user_id::text, 'Changed access for ' || coalesce(NEW.display_name, 'a team member'),
      jsonb_build_object('role', NEW.role, 'active', NEW.is_active, 'bookings', NEW.can_manage_bookings, 'enquiries', NEW.can_manage_enquiries, 'experiences', NEW.can_manage_experiences, 'shop', NEW.can_manage_shop));
  END IF;
  RETURN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- products
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.products (
  id          text PRIMARY KEY CHECK (id ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND length(id) <= 80),
  status      text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published', 'archived')),
  name        text CHECK (name IS NULL OR length(name) BETWEEN 1 AND 160),
  category_id text CHECK (category_id IS NULL OR category_id ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  description text CHECK (description IS NULL OR length(description) <= 2000),
  price       numeric(12,2) CHECK (price IS NULL OR (price > 0 AND price < 10000000)),
  currency    text NOT NULL DEFAULT 'KES' CHECK (currency ~ '^[A-Z]{3}$'),
  stock       integer CHECK (stock IS NULL OR (stock >= 0 AND stock <= 100000)),
  image_url   text CHECK (image_url IS NULL OR (image_url ~ '^https://' AND length(image_url) <= 600)),
  poster_path text CHECK (poster_path IS NULL OR length(poster_path) <= 300),
  image_alt   text CHECK (image_alt IS NULL OR length(image_alt) <= 200),
  sort_order  integer,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  created_by  uuid,
  updated_by  uuid
);

CREATE OR REPLACE FUNCTION public.products_stamp()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  IF TG_OP = 'INSERT' THEN NEW.created_by := auth.uid(); END IF;
  IF NEW.status = 'published' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'published') THEN
    IF coalesce(btrim(NEW.name), '') = '' OR NEW.price IS NULL OR NEW.category_id IS NULL THEN
      RAISE EXCEPTION 'A name, a price and a category are required before publishing a product.';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS products_stamp ON public.products;
CREATE TRIGGER products_stamp BEFORE INSERT OR UPDATE ON public.products
  FOR EACH ROW EXECUTE FUNCTION public.products_stamp();

ALTER TABLE public.products ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.products FROM anon, authenticated;
GRANT SELECT ON public.products TO anon, authenticated;
GRANT INSERT (id, status, name, category_id, description, price, currency, stock, image_url, poster_path, image_alt, sort_order)
  ON public.products TO authenticated;
GRANT UPDATE (status, name, category_id, description, price, currency, stock, image_url, poster_path, image_alt, sort_order)
  ON public.products TO authenticated;
GRANT SELECT ON public.products TO service_role;
GRANT UPDATE (stock) ON public.products TO service_role;
-- No DELETE grant for anyone: products are archived, never deleted.

DROP POLICY IF EXISTS "Public reads published products" ON public.products;
CREATE POLICY "Public reads published products" ON public.products FOR SELECT TO anon, authenticated
  USING (status = 'published');
DROP POLICY IF EXISTS "Shop staff read all products" ON public.products;
CREATE POLICY "Shop staff read all products" ON public.products FOR SELECT TO authenticated
  USING (public.has_permission('shop'));
DROP POLICY IF EXISTS "Shop staff add products" ON public.products;
CREATE POLICY "Shop staff add products" ON public.products FOR INSERT TO authenticated
  WITH CHECK (public.has_permission('shop'));
DROP POLICY IF EXISTS "Shop staff edit products" ON public.products;
CREATE POLICY "Shop staff edit products" ON public.products FOR UPDATE TO authenticated
  USING (public.has_permission('shop')) WITH CHECK (public.has_permission('shop'));

-- Ids of built-in products the team has taken down (ids only, safe for anon).
CREATE OR REPLACE FUNCTION public.unpublished_product_ids()
RETURNS text[] LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce(array_agg(id), '{}') FROM public.products WHERE status <> 'published';
$$;
REVOKE ALL ON FUNCTION public.unpublished_product_ids() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.unpublished_product_ids() TO anon, authenticated;

CREATE OR REPLACE FUNCTION public.audit_products() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    PERFORM public.log_audit('product.created', 'product', NEW.id, 'Created product ' || coalesce(NEW.name, NEW.id) || ' (' || NEW.status || ')');
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit('product.status', 'product', NEW.id, coalesce(NEW.name, NEW.id) || ': ' || OLD.status || ' to ' || NEW.status);
  ELSIF to_jsonb(NEW) - 'updated_at' - 'updated_by' - 'stock' IS DISTINCT FROM to_jsonb(OLD) - 'updated_at' - 'updated_by' - 'stock' THEN
    PERFORM public.log_audit('product.updated', 'product', NEW.id, 'Edited product ' || coalesce(NEW.name, NEW.id));
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_products ON public.products;
CREATE TRIGGER audit_products AFTER INSERT OR UPDATE ON public.products FOR EACH ROW EXECUTE FUNCTION public.audit_products();

-- ---------------------------------------------------------------------------
-- orders, items, payments (written by the checkout functions only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.generate_order_reference() RETURNS text LANGUAGE plpgsql AS $$
DECLARE alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; ref text; i int;
BEGIN
  LOOP
    ref := 'ORD-';
    FOR i IN 1..8 LOOP ref := ref || substr(alphabet, 1 + floor(random() * length(alphabet))::int, 1); END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.shop_orders WHERE reference = ref);
  END LOOP;
  RETURN ref;
END $$;

CREATE TABLE IF NOT EXISTS public.shop_orders (
  id                uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  reference         text UNIQUE,
  status            text NOT NULL DEFAULT 'awaiting_payment' CHECK (status IN ('awaiting_payment', 'paid', 'payment_failed', 'cancelled')),
  fulfilment_status text NOT NULL DEFAULT 'new' CHECK (fulfilment_status IN ('new', 'packed', 'dispatched', 'delivered', 'cancelled')),
  customer_name     text NOT NULL CHECK (length(customer_name) BETWEEN 1 AND 120),
  customer_email    text NOT NULL CHECK (length(customer_email) BETWEEN 3 AND 254),
  customer_phone    text CHECK (customer_phone IS NULL OR length(customer_phone) <= 25),
  delivery_note     text CHECK (delivery_note IS NULL OR length(delivery_note) <= 1000),
  subtotal          numeric(12,2) NOT NULL CHECK (subtotal > 0),
  currency          text NOT NULL CHECK (currency ~ '^[A-Z]{3}$'),
  payment_method    text NOT NULL CHECK (payment_method IN ('mpesa', 'card')),
  staff_note        text CHECK (staff_note IS NULL OR length(staff_note) <= 2000),
  created_at        timestamptz NOT NULL DEFAULT now(),
  paid_at           timestamptz,
  updated_at        timestamptz NOT NULL DEFAULT now()
);

CREATE OR REPLACE FUNCTION public.shop_orders_defaults() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    NEW.reference := coalesce(NEW.reference, public.generate_order_reference());
    NEW.status := 'awaiting_payment';       -- only the payment functions move it on
    NEW.fulfilment_status := 'new';
    NEW.paid_at := NULL;
  ELSE
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS shop_orders_defaults ON public.shop_orders;
CREATE TRIGGER shop_orders_defaults BEFORE INSERT OR UPDATE ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_defaults();

CREATE TABLE IF NOT EXISTS public.shop_order_items (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id   uuid NOT NULL REFERENCES public.shop_orders(id),
  product_id text NOT NULL,
  name       text NOT NULL,
  unit_price numeric(12,2) NOT NULL CHECK (unit_price > 0),
  qty        integer NOT NULL CHECK (qty BETWEEN 1 AND 50)
);
CREATE INDEX IF NOT EXISTS shop_order_items_order_idx ON public.shop_order_items (order_id);

CREATE TABLE IF NOT EXISTS public.payments (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id     uuid NOT NULL REFERENCES public.shop_orders(id),
  provider     text NOT NULL CHECK (provider IN ('mpesa', 'stripe')),
  status       text NOT NULL DEFAULT 'initiated' CHECK (status IN ('initiated', 'succeeded', 'failed', 'cancelled')),
  amount       numeric(12,2) NOT NULL CHECK (amount > 0),
  currency     text NOT NULL,
  provider_ref text,
  receipt      text,
  result_code  text,
  result_desc  text,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_ref)
);
CREATE INDEX IF NOT EXISTS payments_order_idx ON public.payments (order_id);

ALTER TABLE public.shop_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shop_order_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payments ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.shop_orders, public.shop_order_items, public.payments FROM anon, authenticated;
GRANT SELECT ON public.shop_orders, public.shop_order_items, public.payments TO authenticated;
GRANT UPDATE (fulfilment_status, staff_note) ON public.shop_orders TO authenticated;
GRANT SELECT, INSERT ON public.shop_orders, public.shop_order_items, public.payments TO service_role;
GRANT UPDATE (payment_method) ON public.shop_orders TO service_role;
GRANT UPDATE (provider_ref) ON public.payments TO service_role;

DROP POLICY IF EXISTS "Shop staff read orders" ON public.shop_orders;
CREATE POLICY "Shop staff read orders" ON public.shop_orders FOR SELECT TO authenticated USING (public.has_permission('shop'));
DROP POLICY IF EXISTS "Shop staff update fulfilment" ON public.shop_orders;
CREATE POLICY "Shop staff update fulfilment" ON public.shop_orders FOR UPDATE TO authenticated
  USING (public.has_permission('shop')) WITH CHECK (public.has_permission('shop'));
DROP POLICY IF EXISTS "Shop staff read order items" ON public.shop_order_items;
CREATE POLICY "Shop staff read order items" ON public.shop_order_items FOR SELECT TO authenticated USING (public.has_permission('shop'));
DROP POLICY IF EXISTS "Shop staff read payments" ON public.payments;
CREATE POLICY "Shop staff read payments" ON public.payments FOR SELECT TO authenticated USING (public.has_permission('shop'));

-- Fulfilment can only move forward from a PAID order.
CREATE OR REPLACE FUNCTION public.shop_orders_fulfilment_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.fulfilment_status IS DISTINCT FROM OLD.fulfilment_status AND NEW.fulfilment_status <> 'cancelled' AND OLD.status <> 'paid' THEN
    RAISE EXCEPTION 'An order must be paid before it can be packed, dispatched or delivered.';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS shop_orders_fulfilment_guard ON public.shop_orders;
CREATE TRIGGER shop_orders_fulfilment_guard BEFORE UPDATE ON public.shop_orders
  FOR EACH ROW EXECUTE FUNCTION public.shop_orders_fulfilment_guard();

CREATE OR REPLACE FUNCTION public.audit_orders() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    PERFORM public.log_audit('order.payment', 'order', NEW.reference, NEW.reference || ': ' || OLD.status || ' to ' || NEW.status);
  ELSIF NEW.fulfilment_status IS DISTINCT FROM OLD.fulfilment_status THEN
    PERFORM public.log_audit('order.fulfilment', 'order', NEW.reference, NEW.reference || ': ' || OLD.fulfilment_status || ' to ' || NEW.fulfilment_status);
  END IF;
  RETURN NULL;
END $$;
DROP TRIGGER IF EXISTS audit_orders ON public.shop_orders;
CREATE TRIGGER audit_orders AFTER UPDATE ON public.shop_orders FOR EACH ROW EXECUTE FUNCTION public.audit_orders();

-- ---------------------------------------------------------------------------
-- Applying a payment result (service role only, idempotent)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.mark_order_paid(p_payment uuid, p_receipt text, p_code text, p_desc text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pay public.payments; ord public.shop_orders;
BEGIN
  SELECT * INTO pay FROM public.payments WHERE id = p_payment FOR UPDATE;
  IF NOT FOUND THEN RETURN false; END IF;
  IF pay.status = 'succeeded' THEN RETURN true; END IF;   -- already applied
  SELECT * INTO ord FROM public.shop_orders WHERE id = pay.order_id FOR UPDATE;
  UPDATE public.payments SET status = 'succeeded', receipt = left(p_receipt, 100), result_code = left(p_code, 40),
    result_desc = left(p_desc, 300), updated_at = now() WHERE id = pay.id;
  IF ord.status <> 'paid' THEN
    UPDATE public.shop_orders SET status = 'paid', paid_at = now() WHERE id = ord.id;
    -- Tracked stock only (NULL = not tracked); never below zero.
    UPDATE public.products p SET stock = GREATEST(p.stock - i.qty, 0)
      FROM public.shop_order_items i
      WHERE i.order_id = ord.id AND p.id = i.product_id AND p.stock IS NOT NULL;
  END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.mark_payment_failed(p_payment uuid, p_status text, p_code text, p_desc text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE pay public.payments;
BEGIN
  IF p_status NOT IN ('failed', 'cancelled') THEN RAISE EXCEPTION 'Invalid payment status'; END IF;
  SELECT * INTO pay FROM public.payments WHERE id = p_payment FOR UPDATE;
  IF NOT FOUND OR pay.status <> 'initiated' THEN RETURN false; END IF;  -- a success is never overwritten
  UPDATE public.payments SET status = p_status, result_code = left(p_code, 40), result_desc = left(p_desc, 300), updated_at = now() WHERE id = pay.id;
  UPDATE public.shop_orders SET status = 'payment_failed' WHERE id = pay.order_id AND status = 'awaiting_payment';
  RETURN true;
END $$;

REVOKE ALL ON FUNCTION public.mark_order_paid(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.mark_payment_failed(uuid, text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.mark_order_paid(uuid, text, text, text) TO service_role;
GRANT EXECUTE ON FUNCTION public.mark_payment_failed(uuid, text, text, text) TO service_role;

-- ---------------------------------------------------------------------------
-- Storage: shop staff may write product images under products/
-- ---------------------------------------------------------------------------
DO $$
BEGIN
  IF to_regclass('storage.buckets') IS NULL THEN
    RAISE NOTICE 'storage schema not found; skipping (Supabase projects have it).';
    RETURN;
  END IF;
  DROP POLICY IF EXISTS "Shop staff upload product media" ON storage.objects;
  CREATE POLICY "Shop staff upload product media" ON storage.objects FOR INSERT TO authenticated
    WITH CHECK (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'products' AND public.has_permission('shop'));
  DROP POLICY IF EXISTS "Shop staff replace product media" ON storage.objects;
  CREATE POLICY "Shop staff replace product media" ON storage.objects FOR UPDATE TO authenticated
    USING (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'products' AND public.has_permission('shop'))
    WITH CHECK (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'products' AND public.has_permission('shop'));
  DROP POLICY IF EXISTS "Shop staff delete product media" ON storage.objects;
  CREATE POLICY "Shop staff delete product media" ON storage.objects FOR DELETE TO authenticated
    USING (bucket_id = 'experience-media' AND (storage.foldername(name))[1] = 'products' AND public.has_permission('shop'));
END $$;
