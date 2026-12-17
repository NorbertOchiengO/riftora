/*
# Shop: staff can confirm a payment they have verified themselves

For the case where the money is visible on the business side (M-Pesa statement or
Stripe dashboard) but the site never heard about it (delayed or lost callback, customer
closed the page). Staff with Shop permission record the transaction ID and a note; the
order is marked paid, stock is reduced and the action is written to the audit log.
Only orders still waiting for payment (or failed) can be confirmed, and a transaction ID
that already paid another order is refused.
*/
CREATE OR REPLACE FUNCTION public.staff_mark_order_paid(p_order uuid, p_reference text, p_note text)
RETURNS text LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE ord public.shop_orders; pay public.payments; ref text := upper(btrim(coalesce(p_reference, '')));
BEGIN
  IF NOT public.has_permission('shop') THEN RAISE EXCEPTION 'You do not have permission to confirm payments.'; END IF;
  IF length(ref) < 6 OR length(ref) > 100 THEN RAISE EXCEPTION 'Enter the transaction ID from your M-Pesa statement or Stripe dashboard.'; END IF;
  SELECT * INTO ord FROM public.shop_orders WHERE id = p_order FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Unknown order.'; END IF;
  IF ord.status = 'paid' THEN RAISE EXCEPTION 'This order is already marked paid.'; END IF;
  IF ord.status NOT IN ('awaiting_payment', 'payment_failed') THEN RAISE EXCEPTION 'This order cannot be confirmed in its current state.'; END IF;
  IF EXISTS (SELECT 1 FROM public.payments WHERE order_id <> ord.id AND status = 'succeeded' AND upper(receipt) = ref) THEN
    RAISE EXCEPTION 'That transaction ID is already linked to another order.';
  END IF;
  SELECT * INTO pay FROM public.payments WHERE order_id = ord.id ORDER BY created_at DESC LIMIT 1;
  IF NOT FOUND THEN RAISE EXCEPTION 'This order has no payment attempt on record.'; END IF;
  PERFORM public.mark_order_paid(pay.id, ref, 'manual', left('Confirmed by staff' || CASE WHEN btrim(coalesce(p_note, '')) <> '' THEN ': ' || btrim(p_note) ELSE '' END, 300));
  UPDATE public.payment_claims SET status = 'verified', reviewed_by = auth.uid(), reviewed_at = now() WHERE order_id = ord.id AND status = 'pending';
  PERFORM public.log_audit('order.payment_confirmed_manually', 'order', ord.reference, ord.reference || ': payment confirmed by staff, transaction ' || ref);
  RETURN ord.reference;
END $$;
REVOKE ALL ON FUNCTION public.staff_mark_order_paid(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.staff_mark_order_paid(uuid, text, text) TO authenticated;
