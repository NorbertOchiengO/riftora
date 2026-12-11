/*
# Shop: M-Pesa confirmation-code claims and paid-order confirmation emails

A customer who has paid on their phone can type the M-Pesa confirmation code
(for example "QGH7XYZ123"). The code on its own NEVER marks an order paid:
- If the same receipt already arrived from Safaricom for that order, the order is
  already paid and the claim is answered "paid".
- Otherwise the code is stored as a PENDING claim for shop staff, who compare it
  with the M-Pesa statement and then confirm or reject it in the dashboard.

Also adds shop_orders.confirmation_sent_at so a customer gets one "order
confirmed" email only, however many times a payment result is delivered.

Payments themselves stay behind the SHOP_PAYMENTS_ENABLED switch in the edge
functions (default off). Nothing here moves money.
*/

ALTER TABLE public.shop_orders ADD COLUMN IF NOT EXISTS confirmation_sent_at timestamptz;
GRANT SELECT ON public.shop_orders TO service_role;
GRANT UPDATE (confirmation_sent_at) ON public.shop_orders TO service_role;
GRANT SELECT ON public.shop_order_items TO service_role;
GRANT SELECT, UPDATE (receipt) ON public.payments TO service_role;

CREATE TABLE IF NOT EXISTS public.payment_claims (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id    uuid NOT NULL REFERENCES public.shop_orders(id) ON DELETE CASCADE,
  code        text NOT NULL CHECK (code ~ '^[A-Z0-9]{10}$'),
  status      text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'verified', 'rejected')),
  created_at  timestamptz NOT NULL DEFAULT now(),
  reviewed_by uuid,
  reviewed_at timestamptz
);
-- One live claim per M-Pesa code, so a single receipt cannot pay two orders.
CREATE UNIQUE INDEX IF NOT EXISTS payment_claims_live_code ON public.payment_claims (code) WHERE status <> 'rejected';
CREATE INDEX IF NOT EXISTS payment_claims_order ON public.payment_claims (order_id);

ALTER TABLE public.payment_claims ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.payment_claims FROM anon, authenticated;
GRANT SELECT ON public.payment_claims TO authenticated;
GRANT SELECT ON public.payment_claims TO service_role;
DROP POLICY IF EXISTS "Shop staff read claims" ON public.payment_claims;
CREATE POLICY "Shop staff read claims" ON public.payment_claims FOR SELECT TO authenticated USING (public.has_permission('shop'));

-- Customer side (edge function, service role only). Returns 'paid' | 'pending' | 'not_found' | 'in_use'.
CREATE OR REPLACE FUNCTION public.submit_payment_claim(p_reference text, p_email text, p_code text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ord public.shop_orders; v_code text := upper(btrim(p_code));
BEGIN
  IF v_code !~ '^[A-Z0-9]{10}$' THEN RETURN 'not_found'; END IF;
  SELECT * INTO ord FROM public.shop_orders WHERE reference = upper(p_reference) AND customer_email = lower(p_email);
  IF NOT FOUND THEN RETURN 'not_found'; END IF;
  IF ord.status = 'paid' THEN RETURN 'paid'; END IF;
  -- Safaricom already told us about this receipt for this order.
  IF EXISTS (SELECT 1 FROM public.payments WHERE order_id = ord.id AND status = 'succeeded' AND upper(receipt) = v_code) THEN RETURN 'paid'; END IF;
  -- The same receipt is already attached to another order.
  IF EXISTS (SELECT 1 FROM public.payments WHERE order_id <> ord.id AND status = 'succeeded' AND upper(receipt) = v_code)
     OR EXISTS (SELECT 1 FROM public.payment_claims WHERE payment_claims.code = v_code AND status <> 'rejected' AND order_id <> ord.id) THEN
    RETURN 'in_use';
  END IF;
  IF ord.payment_method <> 'mpesa' THEN RETURN 'not_found'; END IF;
  INSERT INTO public.payment_claims (order_id, code) VALUES (ord.id, v_code) ON CONFLICT DO NOTHING;
  RETURN 'pending';
END $$;
REVOKE ALL ON FUNCTION public.submit_payment_claim(text, text, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_payment_claim(text, text, text) TO service_role;

-- Staff side: confirm (marks the order paid with that receipt) or reject.
CREATE OR REPLACE FUNCTION public.review_payment_claim(p_claim uuid, p_approve boolean)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE cl public.payment_claims; pay public.payments; ref text;
BEGIN
  IF NOT public.has_permission('shop') THEN RAISE EXCEPTION 'You do not have permission to review payments.'; END IF;
  SELECT * INTO cl FROM public.payment_claims WHERE id = p_claim FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown claim.'; END IF;
  IF cl.status <> 'pending' THEN RAISE EXCEPTION 'This claim was already reviewed.'; END IF;
  SELECT reference INTO ref FROM public.shop_orders WHERE id = cl.order_id;
  IF p_approve THEN
    SELECT * INTO pay FROM public.payments WHERE order_id = cl.order_id AND provider = 'mpesa' ORDER BY created_at DESC LIMIT 1;
    IF NOT FOUND THEN RAISE EXCEPTION 'This order has no M-Pesa payment record.'; END IF;
    PERFORM public.mark_order_paid(pay.id, cl.code, 'manual', 'Confirmed by staff against the M-Pesa statement');
    UPDATE public.payment_claims SET status = 'verified', reviewed_by = auth.uid(), reviewed_at = now() WHERE id = cl.id;
    PERFORM public.log_audit('order.claim_verified', 'order', ref, ref || ': M-Pesa code ' || cl.code || ' confirmed');
  ELSE
    UPDATE public.payment_claims SET status = 'rejected', reviewed_by = auth.uid(), reviewed_at = now() WHERE id = cl.id;
    PERFORM public.log_audit('order.claim_rejected', 'order', ref, ref || ': M-Pesa code ' || cl.code || ' rejected');
  END IF;
  RETURN ref;
END $$;
REVOKE ALL ON FUNCTION public.review_payment_claim(uuid, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.review_payment_claim(uuid, boolean) TO authenticated;
