-- R5 (#666): «بلغني» tutor alerts open the right door and speak its language.
--
-- tg_notify_tutor_demand_on_capability is re-derived from its live definition
-- (pg_get_functiondef on Production, first added in
-- 20261128130000_quran_music_categories.sql). Only the inserted notification
-- changes:
--   * deep link: an online request now carries its door
--     ('/online/tutors?category=<slug>'), so the app opens that door in online
--     mode instead of the switched-off school tutoring page; the web directory
--     ignores the extra parameter. At-home requests keep '/category/<slug>'.
--     A service with no category falls back to '/home' instead of 'tutoring'.
--   * copy: Quran says «محفظ» and «حصة التحفيظ»; every other door says
--     «حصتك» instead of «درسك».
-- Matching, the notified_at update and the payload are unchanged.

CREATE OR REPLACE FUNCTION public.tg_notify_tutor_demand_on_capability()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_offering text;
  v_slug text;
  v_quran boolean;
  r record;
BEGIN
  IF NEW.status <> 'approved'
     OR (TG_OP = 'UPDATE' AND OLD.status IS NOT DISTINCT FROM 'approved') THEN
    RETURN NEW;
  END IF;

  SELECT p.offering_mode INTO v_offering
    FROM public.providers p
   WHERE p.id = NEW.provider_id AND p.onboarding_status = 'APPROVED';
  IF NOT FOUND THEN
    RETURN NEW;
  END IF;

  -- #666: the door of the request decides the link and the wording.
  SELECT c.slug INTO v_slug
    FROM public.services s
    JOIN public.categories c ON c.id = s.category_id
   WHERE s.id = NEW.service_id;
  v_quran := v_slug = 'quran';

  FOR r IN
    UPDATE public.tutor_demand_requests d
       SET notified_at = now()
     WHERE d.notified_at IS NULL
       AND d.service_id = NEW.service_id
       AND (d.subject_id IS NULL OR d.subject_id = NEW.subject_id)
       AND (d.curriculum_id IS NULL OR d.curriculum_id = NEW.curriculum_id)
       AND (d.level_id IS NULL OR d.level_id = NEW.level_id)
       AND (
         (d.service_mode = 'online' AND COALESCE(v_offering, 'in_person') IN ('online', 'both'))
         OR (d.service_mode = 'in_person' AND COALESCE(v_offering, 'in_person') IN ('in_person', 'both'))
       )
    RETURNING d.id, d.customer_id, d.service_mode, d.subject_id
  LOOP
    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
    ) VALUES (
      r.customer_id, 'tutor_demand_available', 'system',
      CASE WHEN v_quran THEN 'A Quran teacher is available' ELSE 'A tutor is available' END,
      CASE WHEN v_quran
        THEN 'A Quran teacher who matches your request just joined. Book a memorization session now.'
        ELSE 'A tutor who matches your request just joined. Book a lesson now.' END,
      CASE WHEN v_quran THEN 'A Quran teacher is available' ELSE 'A tutor is available' END,
      CASE WHEN v_quran THEN 'فيه محفظ متاح دلوقتي' ELSE 'فيه مدرس متاح دلوقتي' END,
      CASE WHEN v_quran
        THEN 'A Quran teacher who matches your request just joined. Book a memorization session now.'
        ELSE 'A tutor who matches your request just joined. Book a lesson now.' END,
      CASE WHEN v_quran
        THEN 'فيه محفظ مناسب لطلبك انضم دلوقتي، احجز حصة التحفيظ'
        ELSE 'فيه مدرس مناسب لطلبك انضم دلوقتي، احجز حصتك' END,
      jsonb_build_object(
        'demand_request_id', r.id,
        'service_id', NEW.service_id,
        'subject_id', r.subject_id,
        'provider_id', NEW.provider_id,
        'service_mode', r.service_mode
      ),
      CASE
        WHEN v_slug IS NULL THEN '/home'
        WHEN r.service_mode = 'online' THEN '/online/tutors?category=' || v_slug
        ELSE '/category/' || v_slug
      END
    );
  END LOOP;

  RETURN NEW;
END;
$function$;
