-- Customer-initiated payments need the same verified phone as bookings.

CREATE OR REPLACE FUNCTION public.tg_payment_requires_customer_verified_phone()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
BEGIN
  IF auth.uid() IS NOT NULL
     AND auth.uid() = NEW.customer_id
     AND NOT public.famy_profile_phone_is_verified(NEW.customer_id) THEN
    RAISE EXCEPTION 'PAYMENT_PHONE_UNVERIFIED: Verify your mobile number before paying.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_payment_requires_customer_verified_phone() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_payment_requires_customer_verified_phone ON public.payments;
CREATE TRIGGER trg_payment_requires_customer_verified_phone
  BEFORE INSERT ON public.payments
  FOR EACH ROW EXECUTE FUNCTION public.tg_payment_requires_customer_verified_phone();