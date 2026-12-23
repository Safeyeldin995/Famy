-- The approval rule on the server too (admin pre-launch fixes, review round 2).
--
-- Product Owner rule (December 2026): an application is approved only when the
-- profile is complete, the required ID documents are accepted, no item is still
-- pending and at least one service is accepted. Rejected services and teaching
-- groups stay rejected and are never bookable.
--
-- Before, only the admin page enforced "nothing pending" and "one service
-- accepted". admin_approve_provider_application_all (20261217090000) approved
-- every still-pending document, service and teaching group itself, and never
-- checked for an accepted service, so a stale admin tab or a direct RPC call
-- could approve undecided items, or a provider whose every service was rejected.
--
-- 1. admin_approve_provider_application_all
--    * refuses (SQLSTATE 23514, HINT 'items_pending') while any document,
--      provider service or in-scope teaching group is still pending: the admin
--      decides every item first, as the review page already requires (its
--      «اعتماد الطلب» button only opens when nothing is pending);
--    * refuses (SQLSTATE 23514, HINT 'no_approved_service') when no provider
--      service is accepted;
--    * no longer approves pending rows itself (there are none left once the
--      check passes). It still returns the same keys, now always 0;
--    * teaching groups of a rejected, paused or removed service are outside the
--      decision: they are neither approved nor counted as pending (the review
--      page lists them under their service, locked). A pending group with no
--      provider-service row at all still raises the existing error.
--    Unchanged: the admin check, the row lock, the self-approval block, the
--    status check, the provider-side requirement list, and the final
--    admin_provider_onboarding_action('approve'), which still requires both
--    identity documents to be approved.
--
-- 2. admin_review_teaching_group refuses to approve a group whose provider
--    service is rejected, paused or removed: such a group can never be offered
--    to customers. Rejecting or suspending such a group still works.
--
-- 3. provider_services.reviewed_at: when the admin last accepted or rejected the
--    row, stamped by a trigger (clients cannot write it). provider_services had
--    no timestamp, so the provider apps and the admin page could not tell a
--    service rejected in the current review round from one rejected in an
--    earlier round (for example before a partial approval). Existing rows keep
--    NULL, which the apps read as "unknown" and still count (the earlier
--    behaviour). provider_documents and provider_teaching_capabilities already
--    have reviewed_at.
--
-- Functions are patched in place from their live definitions. Each anchor must
-- occur exactly once; when it is missing, its replacement must already occur
-- exactly once (re-run), otherwise the migration fails loudly. CREATE OR
-- REPLACE keeps the existing grants. No money, RLS or grant change. Safe to re-run.

ALTER TABLE public.provider_services
  ADD COLUMN IF NOT EXISTS reviewed_at timestamptz;

COMMENT ON COLUMN public.provider_services.reviewed_at IS
  'When an admin last accepted or rejected this provider service (set by trg_stamp_provider_service_review). NULL: never decided, or decided before 20261224100000.';

-- Server-owned: stamped when the row becomes approved or rejected (or the
-- rejection reason changes); any other write keeps the stored value.
CREATE OR REPLACE FUNCTION public.tg_stamp_provider_service_review()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IN ('approved', 'rejected') AND (
    TG_OP = 'INSERT'
    OR NEW.status IS DISTINCT FROM OLD.status
    OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
  ) THEN
    NEW.reviewed_at := now();
  ELSIF TG_OP = 'INSERT' THEN
    NEW.reviewed_at := NULL;
  ELSE
    NEW.reviewed_at := OLD.reviewed_at;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_stamp_provider_service_review ON public.provider_services;
CREATE TRIGGER trg_stamp_provider_service_review
  BEFORE INSERT OR UPDATE ON public.provider_services
  FOR EACH ROW EXECUTE FUNCTION public.tg_stamp_provider_service_review();

DO $do$
DECLARE
  r record;
  pair text[];
  v_def text;
  v_new text;
  v_old_count integer;
  v_new_count integer;
BEGIN
  FOR r IN
    SELECT fn, array_agg(ARRAY[old_text, new_text] ORDER BY ord) AS pairs
      FROM (VALUES
    -- 1a. Groups of a rejected, paused or removed service leave the decision.
    (1, 'admin_approve_provider_application_all(uuid)',
     $old$  -- A teaching group cannot be approved without a reviewable provider-service
  -- relationship. Rejected/suspended services are not silently revived.
  IF EXISTS (
    SELECT 1 FROM public.provider_teaching_capabilities c
    WHERE c.provider_id = p_provider_id AND c.status = 'pending'
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_services ps
        WHERE ps.provider_id = p_provider_id AND ps.service_id = c.service_id
          AND ps.status IN ('pending', 'approved')
      )
  ) THEN
    RAISE EXCEPTION 'Pending teaching group has no reviewable provider service.' USING ERRCODE = '23514';
  END IF;$old$,
     $new$  -- A pending teaching group needs its provider-service row. Groups of a
  -- rejected, paused or removed service are outside the decision: they are
  -- never approved here, never bookable, and do not block (20261224100000).
  IF EXISTS (
    SELECT 1 FROM public.provider_teaching_capabilities c
    WHERE c.provider_id = p_provider_id AND c.status = 'pending'
      AND NOT EXISTS (
        SELECT 1 FROM public.provider_services ps
        WHERE ps.provider_id = p_provider_id AND ps.service_id = c.service_id
      )
  ) THEN
    RAISE EXCEPTION 'Pending teaching group has no reviewable provider service.' USING ERRCODE = '23514';
  END IF;

  -- Approval rule (Product Owner, December 2026; 20261224100000): the admin
  -- accepts or rejects every item first, and at least one service is accepted.
  -- A stale page or a direct call cannot approve undecided items.
  IF EXISTS (
       SELECT 1 FROM public.provider_documents d
       WHERE d.provider_id = p_provider_id AND d.status = 'pending'
     )
     OR EXISTS (
       SELECT 1 FROM public.provider_services ps
       WHERE ps.provider_id = p_provider_id AND ps.status = 'pending'
     )
     OR EXISTS (
       SELECT 1 FROM public.provider_teaching_capabilities c
       JOIN public.provider_services ps
         ON ps.provider_id = c.provider_id AND ps.service_id = c.service_id
       WHERE c.provider_id = p_provider_id AND c.status = 'pending'
         AND ps.status IN ('pending', 'approved')
     ) THEN
    RAISE EXCEPTION 'Every document, service and teaching group must be accepted or rejected before approval.'
      USING ERRCODE = '23514', HINT = 'items_pending';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM public.provider_services ps
    WHERE ps.provider_id = p_provider_id AND ps.status = 'approved'
  ) THEN
    RAISE EXCEPTION 'At least one service must be accepted before approval.'
      USING ERRCODE = '23514', HINT = 'no_approved_service';
  END IF;$new$),
    -- 1b. Approve-all no longer decides items itself (nothing is pending here).
    (2, 'admin_approve_provider_application_all(uuid)',
     $old$  -- Approval-only item 1: the documents the provider submitted and that are
  -- still waiting. Same RPC and audit event as approving one document.
  FOR v_document_id IN
    SELECT d.id FROM public.provider_documents d
    WHERE d.provider_id = p_provider_id AND d.status = 'pending' ORDER BY d.id
  LOOP
    PERFORM public.admin_review_provider_document(v_document_id, 'approved', NULL, NULL);
    v_document_count := v_document_count + 1;
  END LOOP;

  -- Approval-only item 2: pending services and teaching groups.
  FOR v_service_id IN
    SELECT ps.id FROM public.provider_services ps
    WHERE ps.provider_id = p_provider_id AND ps.status = 'pending' ORDER BY ps.id
  LOOP
    PERFORM public.admin_set_provider_service_status(v_service_id, 'approved', NULL);
    v_service_count := v_service_count + 1;
  END LOOP;

  FOR v_group IN
    SELECT array_agg(c.id ORDER BY c.id) AS ids
    FROM public.provider_teaching_capabilities c
    WHERE c.provider_id = p_provider_id AND c.status = 'pending'
    GROUP BY c.provider_id, c.service_id, c.subject_id, c.curriculum_id,
      c.session_duration_min, c.session_price
    ORDER BY c.service_id, c.subject_id, c.curriculum_id,
      c.session_duration_min, c.session_price
  LOOP
    PERFORM public.admin_review_teaching_group(v_group.ids, 'approved', NULL);
    v_group_count := v_group_count + 1;
  END LOOP;$old$,
     $new$  -- Every item was decided by the admin before this call (checked above), so
  -- approve-all approves no document, service or teaching group itself. The
  -- returned counts stay for older clients and are always 0 (20261224100000).$new$),
    -- 2. A group of a rejected, paused or removed service is never accepted.
    (3, 'admin_review_teaching_group(uuid[],text,text)',
     $old$  SELECT EXISTS (SELECT 1 FROM public.provider_teaching_capabilities WHERE id = ANY(p_ids) AND status IS DISTINCT FROM p_status) INTO v_changed;$old$,
     $new$  -- A group whose provider service is rejected, paused or removed can never be
  -- offered to customers, so it is never accepted (20261224100000).
  IF p_status = 'approved' AND EXISTS (
    SELECT 1 FROM public.provider_teaching_capabilities c
    JOIN public.provider_services ps
      ON ps.provider_id = c.provider_id AND ps.service_id = c.service_id
    WHERE c.id = ANY(p_ids) AND ps.status IN ('rejected', 'paused', 'removed')
  ) THEN
    RAISE EXCEPTION 'TEACHING_SERVICE_NOT_REVIEWABLE: The provider service of this teaching group is rejected, paused or removed.'
      USING ERRCODE = '23514';
  END IF;

  SELECT EXISTS (SELECT 1 FROM public.provider_teaching_capabilities WHERE id = ANY(p_ids) AND status IS DISTINCT FROM p_status) INTO v_changed;$new$)
      ) AS t(ord, fn, old_text, new_text)
     GROUP BY fn
  LOOP
    v_def := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    v_new := v_def;
    FOREACH pair SLICE 1 IN ARRAY r.pairs LOOP
      v_old_count := (length(v_new) - length(replace(v_new, pair[1], ''))) / length(pair[1]);
      v_new_count := (length(v_new) - length(replace(v_new, pair[2], ''))) / length(pair[2]);
      -- The replacement is checked first: the teaching anchor is part of its own replacement.
      IF v_new_count = 1 THEN
        NULL; -- already applied (re-run)
      ELSIF v_new_count = 0 AND v_old_count = 1 THEN
        v_new := replace(v_new, pair[1], pair[2]);
      ELSE
        RAISE EXCEPTION 'approval rule guard: anchor found % time(s) (replacement % time(s)) in %',
          v_old_count, v_new_count, r.fn;
      END IF;
    END LOOP;
    IF v_new <> v_def THEN
      EXECUTE v_new;
    END IF;
  END LOOP;
END
$do$;
