-- Report a problem without a booking (Product Owner decision, December 2026).
--
-- Additive and safe to re-run. Booking tickets keep every existing check
-- (the reporter must be the booking's customer or provider, one open ticket
-- per booking/opener/category). A general ticket has booking_id NULL, is
-- limited to the categories that make sense without a booking, and is
-- visible only to its opener and admins.
--
-- Rate limit: one open general ticket per (user, category), enforced by a
-- partial unique index. With three general categories a user can have at
-- most 3 open general tickets at a time.

ALTER TABLE public.support_tickets ALTER COLUMN booking_id DROP NOT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS support_tickets_one_active_general_per_category
  ON public.support_tickets(user_id, category)
  WHERE booking_id IS NULL AND status IN ('open', 'pending');

-- Opener reads their own general ticket. Booking tickets keep the existing
-- party rule; admins keep reading everything.
ALTER POLICY support_tickets_party_read ON public.support_tickets
  USING (
    has_role((select auth.uid()), 'admin'::app_role)
    OR (booking_id IS NULL AND user_id = (select auth.uid()))
    OR EXISTS (
      SELECT 1 FROM bookings b
      WHERE b.id = support_tickets.booking_id
        AND (
          b.customer_id = (select auth.uid())
          OR EXISTS (
            SELECT 1 FROM providers p
            WHERE p.id = b.provider_id AND p.profile_id = (select auth.uid())
          )
        )
    )
  );

CREATE OR REPLACE FUNCTION public.create_support_ticket(
  p_booking_id uuid, p_category text, p_subject text, p_description text
) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_booking RECORD;
  v_role text;
  v_id uuid;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;

  IF p_booking_id IS NULL THEN
    -- General ticket: no booking, so only categories that do not need one.
    IF p_category IS NULL OR p_category NOT IN ('app_issue', 'payment', 'other') THEN
      RAISE EXCEPTION 'Invalid ticket category.' USING ERRCODE = '23514';
    END IF;
    v_role := CASE
      WHEN EXISTS (SELECT 1 FROM public.providers p WHERE p.profile_id = v_uid) THEN 'provider'
      ELSE 'customer'
    END;
  ELSE
    SELECT * INTO v_booking FROM public.bookings WHERE id = p_booking_id;
    IF NOT FOUND THEN RAISE EXCEPTION 'Booking not found.' USING ERRCODE = '42501'; END IF;

    IF v_booking.customer_id = v_uid THEN
      v_role := 'customer';
    ELSIF EXISTS (SELECT 1 FROM public.providers p WHERE p.id = v_booking.provider_id AND p.profile_id = v_uid) THEN
      v_role := 'provider';
    ELSE
      RAISE EXCEPTION 'You are not a participant in this booking.' USING ERRCODE = '42501';
    END IF;

    IF p_category IS NULL OR p_category NOT IN ('payment', 'service_quality', 'provider_behavior', 'booking_issue', 'app_issue', 'other') THEN
      RAISE EXCEPTION 'Invalid ticket category.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_subject IS NULL OR btrim(p_subject) = '' THEN
    RAISE EXCEPTION 'A subject is required.' USING ERRCODE = '23514';
  END IF;
  IF p_description IS NULL OR length(btrim(p_description)) < 10 THEN
    RAISE EXCEPTION 'Please provide a more detailed description.' USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1 FROM public.support_tickets
    WHERE booking_id IS NOT DISTINCT FROM p_booking_id
      AND user_id = v_uid AND category = p_category AND status IN ('open', 'pending')
  ) THEN
    IF p_booking_id IS NULL THEN
      RAISE EXCEPTION 'You already have an open support request in this category.' USING ERRCODE = '23514';
    END IF;
    RAISE EXCEPTION 'You already have an open support request in this category for this booking.' USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.support_tickets (booking_id, user_id, opened_by_role, category, subject, description)
  VALUES (p_booking_id, v_uid, v_role, p_category, btrim(p_subject), btrim(p_description))
  RETURNING id INTO v_id;

  RETURN v_id;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.create_support_ticket(uuid, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.create_support_ticket(uuid, text, text, text) TO authenticated;

-- Messages on a general ticket: the opener (with the role they opened it
-- as) and admins. Booking tickets keep the booking-party rule.
CREATE OR REPLACE FUNCTION public.tg_validate_ticket_message()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_ticket RECORD;
  v_role text;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501'; END IF;

  SELECT t.id, t.status, t.user_id, t.booking_id, t.opened_by_role INTO v_ticket
  FROM public.support_tickets t WHERE t.id = NEW.ticket_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Support ticket not found.' USING ERRCODE = '42501'; END IF;

  IF public.has_role(v_uid, 'admin') THEN
    v_role := 'admin';
  ELSIF v_ticket.booking_id IS NULL AND v_ticket.user_id = v_uid THEN
    v_role := v_ticket.opened_by_role;
  ELSIF EXISTS (
    SELECT 1 FROM public.bookings b WHERE b.id = v_ticket.booking_id AND b.customer_id = v_uid
  ) THEN
    v_role := 'customer';
  ELSIF EXISTS (
    SELECT 1 FROM public.bookings b JOIN public.providers p ON p.id = b.provider_id
    WHERE b.id = v_ticket.booking_id AND p.profile_id = v_uid
  ) THEN
    v_role := 'provider';
  ELSE
    RAISE EXCEPTION 'You are not a participant in this support case.' USING ERRCODE = '42501';
  END IF;

  IF v_role <> 'admin' AND v_ticket.status IN ('resolved', 'closed') THEN
    RAISE EXCEPTION 'This support case is closed. Open a new request if you need further help.' USING ERRCODE = '42501';
  END IF;

  NEW.author_id := v_uid;
  NEW.author_role := v_role;
  NEW.created_at := now();
  NEW.body := btrim(NEW.body);
  IF NEW.body = '' THEN RAISE EXCEPTION 'Message body cannot be empty.' USING ERRCODE = '23514'; END IF;
  RETURN NEW;
END;
$$;
REVOKE EXECUTE ON FUNCTION public.tg_validate_ticket_message() FROM PUBLIC, anon, authenticated;
