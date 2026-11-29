-- Canonical domain: famyeg.com (PO, 29 Nov 2026).
-- The database calls three web routes through pg_net (presence poll, email
-- worker, translation worker). Point them at the canonical domain. The legacy
-- famy-chi.vercel.app host keeps serving the same Vercel project, so nothing
-- breaks if a call is in flight during the switch.
-- Only the URL values change; every other key in these settings is preserved.

UPDATE public.settings
SET value = jsonb_set(value, '{url}', to_jsonb('https://famyeg.com/api/online-sessions/presence-poll'::text))
WHERE key = 'online_presence_poll'
  AND value ? 'url';

UPDATE public.settings
SET value = jsonb_set(value, '{url}', to_jsonb('https://famyeg.com/api/notifications/email-worker'::text))
WHERE key = 'email_worker'
  AND value ? 'url';

UPDATE public.settings
SET value = jsonb_set(value, '{worker_url}', to_jsonb('https://famyeg.com/api/translations/process'::text))
WHERE key = 'text_translation'
  AND value ? 'worker_url';

DO $$
DECLARE
  v_left int;
BEGIN
  SELECT count(*) INTO v_left
  FROM public.settings
  WHERE key IN ('online_presence_poll', 'email_worker', 'text_translation')
    AND value::text ILIKE '%famy-chi.vercel.app%';
  IF v_left > 0 THEN
    RAISE EXCEPTION 'canonical domain migration left % worker URL(s) on the legacy host', v_left;
  END IF;
END
$$;
