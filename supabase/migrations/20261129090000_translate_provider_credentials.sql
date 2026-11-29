-- Auto-translate provider credential text (follow-up to #583 and #584).
--
-- The tutor profile's education, experience and certificates now show in the
-- reader's language, like the bio. Only descriptive text is translated; proper
-- names stay exactly as the provider wrote them:
--   provider_education        degree, field_of_study      (institution kept)
--   provider_work_experience  role_title, description     (place kept: it is a school or company name)
--   provider_certificates     title, only once verified   (issuer kept)
--
-- Same pipeline as the bio: triggers record a job (never blocking a save), the
-- worker translates, and readers go through get_text_translations(), which
-- applies the same visibility as public_provider_credentials().

-- ---------------------------------------------------------------------------
-- 1. Triggers
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.tg_provider_education_text_translation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('provider_education', OLD.id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.degree IS DISTINCT FROM OLD.degree THEN
    PERFORM public.enqueue_text_translation(
      'provider_education', NEW.id, 'degree', jsonb_build_object('text', NEW.degree));
  END IF;
  IF TG_OP = 'INSERT' OR NEW.field_of_study IS DISTINCT FROM OLD.field_of_study THEN
    PERFORM public.enqueue_text_translation(
      'provider_education', NEW.id, 'field_of_study', jsonb_build_object('text', NEW.field_of_study));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_provider_education_text_translation skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_provider_education_text_translation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_provider_education_text_translation ON public.provider_education;
CREATE TRIGGER trg_provider_education_text_translation
  AFTER INSERT OR UPDATE OF degree, field_of_study OR DELETE ON public.provider_education
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_education_text_translation();

CREATE OR REPLACE FUNCTION public.tg_provider_experience_text_translation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('provider_experience', OLD.id);
    RETURN OLD;
  END IF;

  IF TG_OP = 'INSERT' OR NEW.role_title IS DISTINCT FROM OLD.role_title THEN
    PERFORM public.enqueue_text_translation(
      'provider_experience', NEW.id, 'role_title', jsonb_build_object('text', NEW.role_title));
  END IF;
  IF TG_OP = 'INSERT' OR NEW.description IS DISTINCT FROM OLD.description THEN
    PERFORM public.enqueue_text_translation(
      'provider_experience', NEW.id, 'description', jsonb_build_object('text', NEW.description));
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_provider_experience_text_translation skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_provider_experience_text_translation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_provider_experience_text_translation ON public.provider_work_experience;
CREATE TRIGGER trg_provider_experience_text_translation
  AFTER INSERT OR UPDATE OF role_title, description OR DELETE ON public.provider_work_experience
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_experience_text_translation();

-- Certificates are public only once verified, so only verified titles are
-- translated; a certificate sent back to review or rejected loses its translation.
CREATE OR REPLACE FUNCTION public.tg_provider_certificate_text_translation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    PERFORM public.forget_text_translations('provider_certificate', OLD.id);
    RETURN OLD;
  END IF;

  IF NEW.status = 'verified' THEN
    IF TG_OP = 'INSERT'
       OR NEW.title IS DISTINCT FROM OLD.title
       OR OLD.status IS DISTINCT FROM 'verified' THEN
      PERFORM public.enqueue_text_translation(
        'provider_certificate', NEW.id, 'title', jsonb_build_object('text', NEW.title));
    END IF;
  ELSE
    PERFORM public.forget_text_translations('provider_certificate', NEW.id);
  END IF;
  RETURN NEW;
EXCEPTION WHEN OTHERS THEN
  RAISE WARNING 'tg_provider_certificate_text_translation skipped: %', SQLERRM;
  RETURN COALESCE(NEW, OLD);
END;
$$;

REVOKE ALL ON FUNCTION public.tg_provider_certificate_text_translation() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_provider_certificate_text_translation ON public.provider_certificates;
CREATE TRIGGER trg_provider_certificate_text_translation
  AFTER INSERT OR UPDATE OF title, status OR DELETE ON public.provider_certificates
  FOR EACH ROW EXECUTE FUNCTION public.tg_provider_certificate_text_translation();

-- ---------------------------------------------------------------------------
-- 2. Readers (re-derived from 20261128153700_auto_translate_provider_text.sql;
--    the provider, provider_service and review branches are unchanged)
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
  ELSIF p_entity_type = 'provider_education' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_education e ON e.id = t.entity_id
    JOIN public.providers p ON p.id = e.provider_id
    WHERE t.entity_type = 'provider_education'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND (
        (p.onboarding_status = 'APPROVED' AND p.deleted_at IS NULL AND p.is_active)
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'provider_experience' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_work_experience w ON w.id = t.entity_id
    JOIN public.providers p ON p.id = w.provider_id
    WHERE t.entity_type = 'provider_experience'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND (
        (p.onboarding_status = 'APPROVED' AND p.deleted_at IS NULL AND p.is_active)
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  ELSIF p_entity_type = 'provider_certificate' THEN
    RETURN QUERY
    SELECT t.entity_id, t.field, t.translated_text, t.source_lang
    FROM public.text_translations t
    JOIN public.provider_certificates c ON c.id = t.entity_id
    JOIN public.providers p ON p.id = c.provider_id
    WHERE t.entity_type = 'provider_certificate'
      AND t.entity_id = ANY (p_entity_ids)
      AND t.target_lang = p_lang
      AND (
        (c.status = 'verified'
          AND p.onboarding_status = 'APPROVED' AND p.deleted_at IS NULL AND p.is_active)
        OR p.profile_id = v_uid
        OR v_is_admin
      );
  END IF;
END;
$$;

REVOKE ALL ON FUNCTION public.get_text_translations(text, uuid[], text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_text_translations(text, uuid[], text)
  TO anon, authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3. Backfill existing rows (jobs only; the worker translates them)
-- ---------------------------------------------------------------------------
SELECT public.enqueue_text_translation('provider_education', e.id, 'degree',
         jsonb_build_object('text', e.degree))
FROM public.provider_education e;

SELECT public.enqueue_text_translation('provider_education', e.id, 'field_of_study',
         jsonb_build_object('text', e.field_of_study))
FROM public.provider_education e
WHERE e.field_of_study IS NOT NULL;

SELECT public.enqueue_text_translation('provider_experience', w.id, 'role_title',
         jsonb_build_object('text', w.role_title))
FROM public.provider_work_experience w;

SELECT public.enqueue_text_translation('provider_experience', w.id, 'description',
         jsonb_build_object('text', w.description))
FROM public.provider_work_experience w
WHERE w.description IS NOT NULL;

SELECT public.enqueue_text_translation('provider_certificate', c.id, 'title',
         jsonb_build_object('text', c.title))
FROM public.provider_certificates c
WHERE c.status = 'verified';
