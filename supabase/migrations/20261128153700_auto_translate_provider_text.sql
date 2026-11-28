-- Auto-translate provider-written public text (Arabic <-> English).
--
-- A tutor writes their bio (or service preparation notes) in one language. A
-- customer reading the app in the other language should see it in their own
-- language, marked as auto-translated, with a way to see the original.
--
-- Design (write time, not view time):
--   * Saving provider text never waits for, or fails because of, translation.
--     Triggers only record a job in text_translation_jobs.
--   * pg_cron runs famy_invoke_text_translation_worker() every minute. When jobs
--     are due it creates a single-use ticket and calls the website route
--     /api/translations/process through pg_net (same pattern as the online
--     presence poller). The route claims jobs, translates with the model, and
--     stores results in text_translations with a hash of the source text, so an
--     unchanged source is never translated twice.
--   * Clients read translations only through get_text_translations(), which
--     applies the same public-visibility rules as the source text.
--   * Customer reviews are not translated automatically. The reader taps
--     «ترجم» and /api/translations/review translates that one review on demand
--     (cached in the same table).
--   * Spend is capped per day (settings.text_translation.daily_char_cap).
--
-- Reusable for other provider-written text (lesson reports, experience and
-- education entries): add a trigger that calls
--   public.enqueue_text_translation('<entity_type>', id, '<field>',
--                                   jsonb_build_object('text', NEW.<column>))
-- (or {"ar": ..., "en": ...} when the table keeps one column per language),
-- and add the entity type with its visibility rule to get_text_translations().

-- ---------------------------------------------------------------------------
-- 1. Tables
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.text_translations (
  entity_type text NOT NULL CHECK (entity_type ~ '^[a-z][a-z_]{1,39}$'),
  entity_id uuid NOT NULL,
  field text NOT NULL CHECK (field ~ '^[a-z][a-z_]{1,39}$'),
  target_lang text NOT NULL CHECK (target_lang IN ('ar', 'en')),
  source_lang text NOT NULL CHECK (source_lang IN ('ar', 'en')),
  source_hash text NOT NULL CHECK (char_length(source_hash) BETWEEN 16 AND 128),
  translated_text text NOT NULL CHECK (char_length(translated_text) BETWEEN 1 AND 12000),
  model text NOT NULL CHECK (char_length(model) BETWEEN 1 AND 100),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_id, field, target_lang),
  CHECK (source_lang <> target_lang)
);

ALTER TABLE public.text_translations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.text_translations FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.text_translations TO service_role;

CREATE TABLE IF NOT EXISTS public.text_translation_jobs (
  entity_type text NOT NULL CHECK (entity_type ~ '^[a-z][a-z_]{1,39}$'),
  entity_id uuid NOT NULL,
  field text NOT NULL CHECK (field ~ '^[a-z][a-z_]{1,39}$'),
  source_texts jsonb NOT NULL CHECK (jsonb_typeof(source_texts) = 'object'),
  version bigint NOT NULL DEFAULT 1,
  attempts integer NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz NULL,
  last_error text NULL,
  enqueued_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (entity_type, entity_id, field)
);

CREATE INDEX IF NOT EXISTS text_translation_jobs_due_idx
  ON public.text_translation_jobs (next_attempt_at);

ALTER TABLE public.text_translation_jobs ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.text_translation_jobs FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.text_translation_jobs TO service_role;

CREATE TABLE IF NOT EXISTS public.text_translation_usage (
  day date PRIMARY KEY,
  calls integer NOT NULL DEFAULT 0,
  chars integer NOT NULL DEFAULT 0
);

ALTER TABLE public.text_translation_usage ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.text_translation_usage FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON public.text_translation_usage TO service_role;

CREATE TABLE IF NOT EXISTS public.text_translation_worker_tickets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  created_at timestamptz NOT NULL DEFAULT now(),
  used_at timestamptz NULL
);

ALTER TABLE public.text_translation_worker_tickets ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.text_translation_worker_tickets FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.text_translation_worker_tickets TO service_role;

-- Worker address (not a secret; the single-use ticket authenticates) and caps.
INSERT INTO public.settings (key, value)
VALUES (
  'text_translation',
  jsonb_build_object(
    'enabled', true,
    'worker_url', 'https://famy-chi.vercel.app/api/translations/process',
    'daily_char_cap', 400000
  )
)
ON CONFLICT (key) DO NOTHING;

-- ---------------------------------------------------------------------------
-- 2. Enqueue (called from triggers; never blocks a save)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enqueue_text_translation(
  p_entity_type text,
  p_entity_id uuid,
  p_field text,
  p_source_texts jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean jsonb := '{}'::jsonb;
  v_key text;
  v_value jsonb;
BEGIN
  IF p_entity_type IS NULL OR p_entity_id IS NULL OR p_field IS NULL THEN
    RETURN;
  END IF;

  IF p_source_texts IS NOT NULL AND jsonb_typeof(p_source_texts) = 'object' THEN
    FOR v_key, v_value IN SELECT key, value FROM jsonb_each(p_source_texts) LOOP
      IF v_key IN ('ar', 'en', 'text')
         AND jsonb_typeof(v_value) = 'string'
         AND btrim(v_value #>> '{}') <> '' THEN
        v_clean := v_clean || jsonb_build_object(v_key, v_value #>> '{}');
      END IF;
    END LOOP;
  END IF;

  -- No text left: drop old translations and any pending job; no model call.
  IF v_clean = '{}'::jsonb THEN
    DELETE FROM public.text_translations
    WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND field = p_field;
    DELETE FROM public.text_translation_jobs
    WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND field = p_field;
    RETURN;
  END IF;

  INSERT INTO public.text_translation_jobs (entity_type, entity_id, field, source_texts)
  VALUES (p_entity_type, p_entity_id, p_field, v_clean)
  ON CONFLICT (entity_type, entity_id, field) DO UPDATE
  SET source_texts = EXCLUDED.source_texts,
      version = public.text_translation_jobs.version + 1,
      attempts = 0,
      next_attempt_at = now(),
      last_error = NULL,
      updated_at = now()
  WHERE public.text_translation_jobs.source_texts IS DISTINCT FROM EXCLUDED.source_texts;
END;
$$;

REVOKE ALL ON FUNCTION public.enqueue_text_translation(text, uuid, text, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.enqueue_text_translation(text, uuid, text, jsonb)
  TO service_role;

CREATE OR REPLACE FUNCTION public.forget_text_translations(
  p_entity_type text,
  p_entity_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  DELETE FROM public.text_translations
  WHERE entity_type = p_entity_type AND entity_id = p_entity_id;
  DELETE FROM public.text_translation_jobs
  WHERE entity_type = p_entity_type AND entity_id = p_entity_id;
END;
$$;

REVOKE ALL ON FUNCTION public.forget_text_translations(text, uuid)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.forget_text_translations(text, uuid) TO service_role;

-- Provider bio (bio_ar / bio_en). Either column may hold either language: the
-- worker detects the language from the text itself.
CREATE OR REPLACE FUNCTION public.tg_provider_bio_text_translation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('provider', OLD.id);
    RETURN OLD;
  END IF;

  PERFORM public.enqueue_text_translation(
    'provider', NEW.id, 'bio',
    jsonb_build_object('ar', NEW.bio_ar, 'en', NEW.bio_en)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  -- Translation must never block saving the profile.
  RAISE WARNING 'tg_provider_bio_text_translation skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_provider_bio_text_translation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_provider_bio_text_translation_ins ON public.providers;
CREATE TRIGGER trg_provider_bio_text_translation_ins
  AFTER INSERT ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_bio_text_translation();

DROP TRIGGER IF EXISTS trg_provider_bio_text_translation_upd ON public.providers;
CREATE TRIGGER trg_provider_bio_text_translation_upd
  AFTER UPDATE OF bio_ar, bio_en ON public.providers
  FOR EACH ROW
  WHEN (OLD.bio_ar IS DISTINCT FROM NEW.bio_ar OR OLD.bio_en IS DISTINCT FROM NEW.bio_en)
  EXECUTE FUNCTION public.tg_provider_bio_text_translation();

DROP TRIGGER IF EXISTS trg_provider_bio_text_translation_del ON public.providers;
CREATE TRIGGER trg_provider_bio_text_translation_del
  AFTER DELETE ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_bio_text_translation();

-- Service preparation notes (one column, any language).
CREATE OR REPLACE FUNCTION public.tg_provider_service_notes_text_translation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('provider_service', OLD.id);
    RETURN OLD;
  END IF;

  PERFORM public.enqueue_text_translation(
    'provider_service', NEW.id, 'preparation_notes',
    jsonb_build_object('text', NEW.preparation_notes)
  );
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_provider_service_notes_text_translation skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_provider_service_notes_text_translation()
  FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_provider_service_notes_text_translation_ins ON public.provider_services;
CREATE TRIGGER trg_provider_service_notes_text_translation_ins
  AFTER INSERT ON public.provider_services
  FOR EACH ROW
  WHEN (NEW.preparation_notes IS NOT NULL)
  EXECUTE FUNCTION public.tg_provider_service_notes_text_translation();

DROP TRIGGER IF EXISTS trg_provider_service_notes_text_translation_upd ON public.provider_services;
CREATE TRIGGER trg_provider_service_notes_text_translation_upd
  AFTER UPDATE OF preparation_notes ON public.provider_services
  FOR EACH ROW
  WHEN (OLD.preparation_notes IS DISTINCT FROM NEW.preparation_notes)
  EXECUTE FUNCTION public.tg_provider_service_notes_text_translation();

DROP TRIGGER IF EXISTS trg_provider_service_notes_text_translation_del ON public.provider_services;
CREATE TRIGGER trg_provider_service_notes_text_translation_del
  AFTER DELETE ON public.provider_services
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_service_notes_text_translation();

-- Reviews: on-demand translations are cached; drop them with the review.
CREATE OR REPLACE FUNCTION public.tg_review_text_translation_cleanup()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('review', OLD.id);
    RETURN OLD;
  END IF;

  IF OLD.comment IS DISTINCT FROM NEW.comment THEN
    DELETE FROM public.text_translations
    WHERE entity_type = 'review' AND entity_id = NEW.id AND field = 'comment';
  END IF;
  IF OLD.provider_reply IS DISTINCT FROM NEW.provider_reply THEN
    DELETE FROM public.text_translations
    WHERE entity_type = 'review' AND entity_id = NEW.id AND field = 'provider_reply';
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_review_text_translation_cleanup skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_review_text_translation_cleanup() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_review_text_translation_cleanup ON public.reviews;
CREATE TRIGGER trg_review_text_translation_cleanup
  AFTER UPDATE OF comment, provider_reply OR DELETE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.tg_review_text_translation_cleanup();

-- ---------------------------------------------------------------------------
-- 3. Worker functions (service_role only)
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.claim_text_translation_ticket(p_ticket uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_ticket IS NULL THEN
    RETURN false;
  END IF;

  UPDATE public.text_translation_worker_tickets
  SET used_at = now()
  WHERE id = p_ticket
    AND used_at IS NULL
    AND created_at >= now() - interval '2 minutes';

  RETURN FOUND;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_text_translation_ticket(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_text_translation_ticket(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.claim_text_translation_jobs(p_limit integer)
RETURNS TABLE (
  entity_type text,
  entity_id uuid,
  field text,
  source_texts jsonb,
  version bigint,
  attempts integer,
  existing_hashes jsonb
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  RETURN QUERY
  WITH picked AS (
    SELECT j.entity_type, j.entity_id, j.field
    FROM public.text_translation_jobs j
    WHERE j.next_attempt_at <= now()
      AND (j.locked_until IS NULL OR j.locked_until < now())
    ORDER BY j.next_attempt_at, j.enqueued_at
    LIMIT LEAST(GREATEST(COALESCE(p_limit, 10), 1), 50)
    FOR UPDATE SKIP LOCKED
  ), claimed AS (
    UPDATE public.text_translation_jobs j
    SET locked_until = now() + interval '5 minutes',
        attempts = j.attempts + 1,
        updated_at = now()
    FROM picked
    WHERE j.entity_type = picked.entity_type
      AND j.entity_id = picked.entity_id
      AND j.field = picked.field
    RETURNING j.entity_type, j.entity_id, j.field, j.source_texts, j.version, j.attempts
  )
  SELECT c.entity_type, c.entity_id, c.field, c.source_texts, c.version, c.attempts,
         COALESCE((
           SELECT jsonb_object_agg(t.target_lang, t.source_hash)
           FROM public.text_translations t
           WHERE t.entity_type = c.entity_type
             AND t.entity_id = c.entity_id
             AND t.field = c.field
         ), '{}'::jsonb)
  FROM claimed c;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_text_translation_jobs(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_text_translation_jobs(integer) TO service_role;

CREATE OR REPLACE FUNCTION public.save_text_translation(
  p_entity_type text,
  p_entity_id uuid,
  p_field text,
  p_target_lang text,
  p_source_lang text,
  p_source_hash text,
  p_translated_text text,
  p_model text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.text_translations (
    entity_type, entity_id, field, target_lang, source_lang, source_hash,
    translated_text, model
  ) VALUES (
    p_entity_type, p_entity_id, p_field, p_target_lang, p_source_lang, p_source_hash,
    btrim(p_translated_text), p_model
  )
  ON CONFLICT (entity_type, entity_id, field, target_lang) DO UPDATE
  SET source_lang = EXCLUDED.source_lang,
      source_hash = EXCLUDED.source_hash,
      translated_text = EXCLUDED.translated_text,
      model = EXCLUDED.model,
      updated_at = now();
END;
$$;

REVOKE ALL ON FUNCTION public.save_text_translation(text, uuid, text, text, text, text, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_text_translation(text, uuid, text, text, text, text, text, text)
  TO service_role;

CREATE OR REPLACE FUNCTION public.finish_text_translation_job(
  p_entity_type text,
  p_entity_id uuid,
  p_field text,
  p_version bigint,
  p_ok boolean,
  p_error text,
  p_keep_langs text[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_job public.text_translation_jobs%ROWTYPE;
BEGIN
  SELECT * INTO v_job
  FROM public.text_translation_jobs
  WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND field = p_field
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN;
  END IF;

  -- The text changed while we were translating: run the job again.
  IF v_job.version <> p_version THEN
    UPDATE public.text_translation_jobs
    SET locked_until = NULL, next_attempt_at = now(), updated_at = now()
    WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND field = p_field;
    RETURN;
  END IF;

  IF COALESCE(p_ok, false) THEN
    DELETE FROM public.text_translations
    WHERE entity_type = p_entity_type
      AND entity_id = p_entity_id
      AND field = p_field
      AND NOT (target_lang = ANY (COALESCE(p_keep_langs, ARRAY[]::text[])));
    DELETE FROM public.text_translation_jobs
    WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND field = p_field;
  ELSE
    UPDATE public.text_translation_jobs
    SET locked_until = NULL,
        last_error = left(COALESCE(p_error, 'unknown'), 500),
        next_attempt_at = now() + LEAST(
          interval '6 hours',
          interval '1 minute' * power(2, LEAST(v_job.attempts, 10))
        ),
        updated_at = now()
    WHERE entity_type = p_entity_type AND entity_id = p_entity_id AND field = p_field;
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.finish_text_translation_job(text, uuid, text, bigint, boolean, text, text[])
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.finish_text_translation_job(text, uuid, text, bigint, boolean, text, text[])
  TO service_role;

-- Daily spend cap, counted in source characters. Returns false when the cap is
-- reached or translation is switched off in settings.
CREATE OR REPLACE FUNCTION public.reserve_text_translation_budget(p_chars integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings jsonb;
  v_cap integer;
  v_day date := (now() AT TIME ZONE 'Africa/Cairo')::date;
  v_ok boolean;
BEGIN
  IF p_chars IS NULL OR p_chars <= 0 THEN
    RETURN false;
  END IF;

  SELECT s.value INTO v_settings FROM public.settings s WHERE s.key = 'text_translation';
  IF v_settings IS NULL OR COALESCE((v_settings->>'enabled')::boolean, false) IS NOT TRUE THEN
    RETURN false;
  END IF;

  v_cap := GREATEST(COALESCE((v_settings->>'daily_char_cap')::integer, 0), 0);
  IF p_chars > v_cap THEN
    RETURN false;
  END IF;

  INSERT INTO public.text_translation_usage AS u (day, calls, chars)
  VALUES (v_day, 1, p_chars)
  ON CONFLICT (day) DO UPDATE
  SET calls = u.calls + 1,
      chars = u.chars + EXCLUDED.chars
  WHERE u.chars + EXCLUDED.chars <= v_cap
  RETURNING true INTO v_ok;

  RETURN COALESCE(v_ok, false);
EXCEPTION WHEN invalid_text_representation THEN
  RETURN false;
END;
$$;

REVOKE ALL ON FUNCTION public.reserve_text_translation_budget(integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reserve_text_translation_budget(integer) TO service_role;

-- Review text for the on-demand «ترجم» button. Only visible reviews.
CREATE OR REPLACE FUNCTION public.review_text_for_translation(p_review_id uuid, p_field text)
RETURNS TABLE (source_text text, existing_hashes jsonb)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF p_field NOT IN ('comment', 'provider_reply') THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    CASE p_field WHEN 'comment' THEN r.comment ELSE r.provider_reply END,
    COALESCE((
      SELECT jsonb_object_agg(t.target_lang, t.source_hash)
      FROM public.text_translations t
      WHERE t.entity_type = 'review' AND t.entity_id = r.id AND t.field = p_field
    ), '{}'::jsonb)
  FROM public.reviews r
  WHERE r.id = p_review_id
    AND r.deleted_at IS NULL
    AND r.moderation_hidden_at IS NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.review_text_for_translation(uuid, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.review_text_for_translation(uuid, text) TO service_role;

-- ---------------------------------------------------------------------------
-- 4. Public read: same visibility as the source text
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_text_translations(
  p_entity_type text,
  p_entity_ids uuid[],
  p_lang text
)
RETURNS TABLE (
  entity_id uuid,
  field text,
  translated_text text,
  source_lang text
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_is_admin boolean := v_uid IS NOT NULL AND public.has_role(v_uid, 'admin');
BEGIN
  IF p_lang NOT IN ('ar', 'en')
     OR p_entity_ids IS NULL
     OR cardinality(p_entity_ids) = 0
     OR cardinality(p_entity_ids) > 200 THEN
    RETURN;
  END IF;

  IF p_entity_type = 'provider' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.providers p ON p.id = t.entity_id
    WHERE t.entity_type = 'provider'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND p.deleted_at IS NULL
      AND (
        p.onboarding_status = 'APPROVED'
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'provider_service' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_services ps ON ps.id = t.entity_id
    JOIN public.providers p ON p.id = ps.provider_id
    WHERE t.entity_type = 'provider_service'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND p.deleted_at IS NULL
      AND (
        p.onboarding_status = 'APPROVED'
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'review' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.reviews r ON r.id = t.entity_id
    WHERE t.entity_type = 'review'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND ((r.deleted_at IS NULL AND r.moderation_hidden_at IS NULL) OR v_is_admin);
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_text_translations(text, uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_text_translations(text, uuid[], text)
  TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5. Cron: wake the website worker when jobs are due
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.famy_invoke_text_translation_worker()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_settings jsonb;
  v_url text;
  v_ticket uuid;
BEGIN
  DELETE FROM public.text_translation_worker_tickets
  WHERE created_at < now() - interval '1 day';

  IF NOT EXISTS (
    SELECT 1 FROM public.text_translation_jobs j
    WHERE j.next_attempt_at <= now()
      AND (j.locked_until IS NULL OR j.locked_until < now())
  ) THEN
    RETURN;
  END IF;

  SELECT s.value INTO v_settings FROM public.settings s WHERE s.key = 'text_translation';
  IF v_settings IS NULL OR COALESCE((v_settings->>'enabled')::boolean, false) IS NOT TRUE THEN
    RETURN;
  END IF;

  v_url := NULLIF(btrim(v_settings->>'worker_url'), '');
  IF v_url IS NULL OR v_url !~ '^https://[^/?#]+/api/translations/process$' THEN
    RAISE NOTICE 'famy_invoke_text_translation_worker skipped: settings.text_translation.worker_url missing or invalid';
    RETURN;
  END IF;

  INSERT INTO public.text_translation_worker_tickets DEFAULT VALUES
  RETURNING id INTO v_ticket;

  PERFORM net.http_post(
    url := v_url,
    headers := jsonb_build_object('Content-Type', 'application/json'),
    body := jsonb_build_object('ticket', v_ticket),
    timeout_milliseconds := 55000
  );
EXCEPTION WHEN invalid_text_representation THEN
  RAISE NOTICE 'famy_invoke_text_translation_worker skipped: invalid settings';
END;
$$;

REVOKE ALL ON FUNCTION public.famy_invoke_text_translation_worker() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.famy_invoke_text_translation_worker() TO service_role;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron')
     AND EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_net') THEN
    IF EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'famy-text-translation') THEN
      PERFORM cron.unschedule('famy-text-translation');
    END IF;
    PERFORM cron.schedule(
      'famy-text-translation',
      '* * * * *',
      'SELECT public.famy_invoke_text_translation_worker();'
    );
  ELSE
    RAISE NOTICE 'famy-text-translation not scheduled: pg_cron and pg_net are required.';
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'famy-text-translation scheduling skipped (%).', SQLERRM;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Backfill existing text once
-- ---------------------------------------------------------------------------
DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.id, p.bio_ar, p.bio_en
    FROM public.providers p
    WHERE p.deleted_at IS NULL
      AND (COALESCE(btrim(p.bio_ar), '') <> '' OR COALESCE(btrim(p.bio_en), '') <> '')
  LOOP
    PERFORM public.enqueue_text_translation(
      'provider', r.id, 'bio', jsonb_build_object('ar', r.bio_ar, 'en', r.bio_en)
    );
  END LOOP;

  FOR r IN
    SELECT ps.id, ps.preparation_notes
    FROM public.provider_services ps
    WHERE COALESCE(btrim(ps.preparation_notes), '') <> ''
  LOOP
    PERFORM public.enqueue_text_translation(
      'provider_service', r.id, 'preparation_notes',
      jsonb_build_object('text', r.preparation_notes)
    );
  END LOOP;
END $$;

NOTIFY pgrst, 'reload schema';
