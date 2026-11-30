-- One-click unsubscribe for notification emails (RFC 8058).
--
-- Gmail and Yahoo expect a List-Unsubscribe header that turns emails off in
-- one POST. The website verifies a signed per-user token and then calls this
-- function with the service role. It turns off the user's existing email
-- preferences (booking_email, reminder_email, provider_email); the enqueue
-- trigger then records future emails as opted_out. Push and in-app
-- notifications are untouched, and the user can turn emails back on in
-- Settings, Notifications. Re-runnable.

CREATE OR REPLACE FUNCTION public.email_unsubscribe_user(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_user_id IS NULL OR NOT EXISTS (SELECT 1 FROM auth.users WHERE id = p_user_id) THEN
    RETURN false;
  END IF;

  INSERT INTO public.notification_preferences (user_id, booking_email, reminder_email, provider_email, updated_at)
  VALUES (p_user_id, false, false, false, now())
  ON CONFLICT (user_id) DO UPDATE
    SET booking_email = false,
        reminder_email = false,
        provider_email = false,
        updated_at = now();

  RETURN true;
END;
$$;

REVOKE ALL ON FUNCTION public.email_unsubscribe_user(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.email_unsubscribe_user(uuid) TO service_role;
