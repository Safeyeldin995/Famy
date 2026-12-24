-- The email worker is handed the oldest due emails first (#992).
--
-- claim_notification_email_batch picked the oldest due rows but returned them in no fixed
-- order: the order inside the subquery is not kept by the UPDATE and the joins. The worker
-- sends them one after another, so a newer email could go out before an older one. The
-- batch is now returned by next_attempt_at, and by id when two rows are due at the same
-- moment.
--
-- Re-derived from 20261130190000_r5_admin_fixes.sql. Only the returned order changes: the
-- same rows are claimed, with the same locking, columns, SECURITY DEFINER, search_path and
-- grants. No row is changed, and a re-run is safe.

CREATE OR REPLACE FUNCTION public.claim_notification_email_batch(
  p_batch_size integer DEFAULT 25,
  p_stale_minutes integer DEFAULT 5
)
RETURNS TABLE(
  id uuid, notification_id uuid, recipient_user_id uuid, attempts integer, to_email text,
  recipient_name text, locale text, type text, title_ar text, title_en text, body_ar text,
  body_en text, deep_link text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $$
BEGIN
  RETURN QUERY
  WITH claimed AS (
    UPDATE public.notification_email_outbox o
    SET status = 'processing', processing_started_at = now()
    FROM (
      SELECT e.id
      FROM public.notification_email_outbox e
      WHERE (e.status IN ('queued', 'failed') AND e.next_attempt_at <= now())
         OR (e.status = 'processing'
             AND e.processing_started_at <= now() - make_interval(mins => GREATEST(p_stale_minutes, 1)))
      ORDER BY e.next_attempt_at ASC
      LIMIT GREATEST(LEAST(COALESCE(p_batch_size, 25), 100), 1)
      FOR UPDATE SKIP LOCKED
    ) c
    WHERE o.id = c.id
    RETURNING o.id, o.notification_id, o.recipient_user_id, o.attempts, o.override_email,
      o.next_attempt_at
  )
  SELECT
    c.id,
    c.notification_id,
    c.recipient_user_id,
    c.attempts,
    COALESCE(c.override_email, public.famy_user_delivery_email(c.recipient_user_id)),
    pr.full_name,
    CASE WHEN pr.locale = 'en' THEN 'en' ELSE 'ar' END,
    n.type,
    COALESCE(n.title_ar, n.title),
    COALESCE(n.title_en, n.title),
    COALESCE(n.body_ar, n.body),
    COALESCE(n.body_en, n.body),
    n.deep_link
  FROM claimed c
  JOIN public.notifications n ON n.id = c.notification_id
  LEFT JOIN public.profiles pr ON pr.id = c.recipient_user_id
  ORDER BY c.next_attempt_at, c.id;
END;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_email_batch(integer, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_email_batch(integer, integer) TO service_role;
