-- Admin «مطلوب منك» badges come from the same rule as the list they open (PR #924, journey h3).
--
-- 1. pending_teaching_groups: the badge counted subject GROUPS while the list it opens
--    (/admin/providers?queue=pending_teaching_groups, admin_work_queue_provider_ids) shows
--    PROVIDERS. The badge now counts providers with a pending group, like the list.
-- 2. Applications queues (new / resubmitted / over SLA): a deleted account («مستخدم محذوف»)
--    stayed in the queue and its badge. Both functions now skip deleted providers and
--    deleted profiles.
--
-- Patched in place (anchors must match exactly; safe to re-run), so no earlier rule of the
-- two functions is rewritten or dropped.
DO $do$
DECLARE
  v_def text;
  v_fn regprocedure;
  v_status constant text := 'p.onboarding_status IN (''SUBMITTED'', ''UNDER_REVIEW'')';
  v_alive constant text :=
    ' AND p.deleted_at IS NULL AND NOT EXISTS (SELECT 1 FROM public.profiles dp WHERE dp.id = p.profile_id AND dp.deleted_at IS NOT NULL)';
  v_group constant text :=
    E'GROUP BY c.provider_id, c.service_id, c.subject_id, c.curriculum_id,\n      c.session_duration_min, c.session_price';
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.admin_work_queue_counts()'::regprocedure,
    'public.admin_work_queue_provider_ids(text)'::regprocedure
  ] LOOP
    v_def := pg_get_functiondef(v_fn);
    IF position('dp.deleted_at' IN v_def) = 0 THEN
      IF position(v_status IN v_def) = 0 THEN
        RAISE EXCEPTION 'admin queue counts: application anchor not found in %', v_fn;
      END IF;
      v_def := replace(v_def, v_status, v_status || v_alive);
    END IF;
    IF v_fn = 'public.admin_work_queue_counts()'::regprocedure
       AND position(v_group IN v_def) > 0 THEN
      v_def := replace(v_def, v_group, 'GROUP BY c.provider_id');
    END IF;
    EXECUTE v_def;
  END LOOP;
  IF position(v_group IN pg_get_functiondef('public.admin_work_queue_counts()'::regprocedure)) > 0 THEN
    RAISE EXCEPTION 'admin queue counts: teaching groups still counted per group';
  END IF;
END;
$do$;
