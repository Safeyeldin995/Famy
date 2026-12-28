-- Issue #1040: keep «not my child» reports in the admin queue until an admin revokes the link;
-- student-removed links still age out after 30 days when a parent account existed.
-- Undo: restore public.admin_list_student_links and public.admin_student_parent_flag_count
-- from supabase/migrations/20261125130000_student_parent_links.sql (lines 729–810).

CREATE OR REPLACE FUNCTION public.admin_list_student_links(
  p_status text DEFAULT NULL,
  p_search text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_search text := NULLIF(btrim(p_search), '');
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;
  RETURN COALESCE(
    (
      SELECT jsonb_agg(row_to_json(x))
      FROM (
        SELECT
          l.id AS link_id,
          l.student_id,
          sp.full_name AS student_name,
          l.parent_id,
          pp.full_name AS parent_name,
          l.status,
          right(l.requested_parent_phone, 3) AS parent_phone_masked,
          CASE
            WHEN position('@' in l.parent_email) > 1 THEN
              left(split_part(l.parent_email, '@', 1), 1) || '***@' || split_part(l.parent_email, '@', 2)
            ELSE '***'
          END AS parent_email_masked,
          l.requested_at,
          l.decided_at,
          l.revoked_by,
          (l.status = 'revoked' AND l.revoked_by = 'student' AND l.parent_id IS NOT NULL)
            AS removed_by_student
        FROM public.student_parent_links l
        JOIN public.profiles sp ON sp.id = l.student_id
        LEFT JOIN public.profiles pp ON pp.id = l.parent_id
        WHERE (p_status IS NULL OR l.status = p_status)
          AND (
            v_search IS NULL
            OR sp.full_name ILIKE '%' || v_search || '%'
            OR COALESCE(pp.full_name, '') ILIKE '%' || v_search || '%'
          )
        ORDER BY
          CASE
            WHEN l.status = 'flagged_not_my_child' THEN 0
            WHEN l.status = 'revoked'
              AND l.revoked_by = 'student'
              AND l.parent_id IS NOT NULL
              AND COALESCE(l.decided_at, l.requested_at) > now() - interval '30 days' THEN 1
            ELSE 2
          END,
          CASE WHEN l.status = 'flagged_not_my_child' THEN COALESCE(l.decided_at, l.requested_at) END ASC,
          l.requested_at DESC
        LIMIT 200
      ) x
    ),
    '[]'::jsonb
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_list_student_links(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_list_student_links(text, text) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_student_parent_flag_count()
RETURNS integer
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin access required.' USING ERRCODE = '42501';
  END IF;
  RETURN (
    SELECT count(*)::integer
    FROM public.student_parent_links l
    WHERE l.status = 'flagged_not_my_child'
      OR (
        l.status = 'revoked'
        AND l.revoked_by = 'student'
        AND l.parent_id IS NOT NULL
        AND COALESCE(l.decided_at, l.requested_at) > now() - interval '30 days'
      )
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_student_parent_flag_count() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_student_parent_flag_count() TO authenticated;