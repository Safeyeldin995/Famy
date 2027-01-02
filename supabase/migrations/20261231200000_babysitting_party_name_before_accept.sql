-- Babysitting (#1108): providers must not see a child first name on pending requests.
-- booking_party_profiles still returns area, zone, and age; member_first_name is NULL
-- until the sitter accepts (non-babysitting bookings unchanged).
--
-- Rollback body: src/lib/db/__tests__/babysitting-party-privacy-migration.test.ts

CREATE OR REPLACE FUNCTION public.booking_party_profiles(p_booking_ids uuid[])
RETURNS TABLE (
  booking_id uuid,
  viewer_role text,
  other_user_id uuid,
  other_name text,
  other_avatar_url text,
  other_phone text,
  area text,
  zone_name_en text,
  zone_name_ar text,
  member_first_name text,
  member_age_years integer
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_admin boolean;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
  END IF;
  IF p_booking_ids IS NULL OR cardinality(p_booking_ids) = 0 THEN
    RETURN;
  END IF;
  IF cardinality(p_booking_ids) > 200 THEN
    RAISE EXCEPTION 'Too many bookings requested' USING ERRCODE = '22023';
  END IF;
  v_admin := public.has_role(v_uid, 'admin');

  RETURN QUERY
  WITH scoped AS (
    SELECT
      b.id,
      b.status,
      b.service_mode,
      b.customer_id,
      pv.profile_id AS provider_user_id,
      CASE
        WHEN b.customer_id = v_uid THEN 'customer'
        WHEN pv.profile_id = v_uid THEN 'provider'
        ELSE 'admin'
      END AS role,
      b.status IN ('confirmed', 'on_the_way', 'arrived', 'arrival_confirmed', 'in_progress', 'completion_requested') AS is_active,
      b.status IN ('pending', 'confirmed', 'on_the_way', 'arrived', 'arrival_confirmed', 'in_progress', 'completion_requested') AS is_open
    FROM public.bookings b
    JOIN public.providers pv ON pv.id = b.provider_id
    WHERE b.id = ANY (p_booking_ids)
      AND b.deleted_at IS NULL
      AND (b.customer_id = v_uid OR pv.profile_id = v_uid OR v_admin)
  )
  SELECT
    s.id,
    s.role,
    other.id,
    NULLIF(btrim(other.full_name), ''),
    other.avatar_url,
    CASE
      WHEN s.service_mode = 'online' AND s.role = 'provider' THEN NULL
      WHEN s.is_active OR s.role = 'admin' THEN other.phone
    END,
    CASE WHEN s.is_active OR s.role = 'admin' OR s.role = 'customer'
      THEN COALESCE(NULLIF(btrim(bl.area), ''), NULLIF(btrim(bl.city), ''))
    END,
    CASE WHEN s.is_open OR s.role IN ('admin', 'customer') THEN bl.zone_name_en END,
    CASE WHEN s.is_open OR s.role IN ('admin', 'customer') THEN bl.zone_name_ar END,
    CASE
      WHEN ((s.role = 'provider' AND s.is_open) OR s.role = 'admin')
        AND NOT (
          s.role = 'provider'
          AND s.status = 'pending'::public.booking_status
          AND cat.slug = 'babysitting'
        )
      THEN NULLIF(split_part(btrim(fm.full_name), ' ', 1), '')
    END,
    CASE WHEN ((s.role = 'provider' AND s.is_open) OR s.role = 'admin') AND fm.date_of_birth IS NOT NULL
      THEN date_part('year', age(current_date, fm.date_of_birth))::integer
    END
  FROM scoped s
  JOIN public.bookings b ON b.id = s.id
  JOIN public.services sv ON sv.id = b.service_id
  JOIN public.categories cat ON cat.id = sv.category_id
  JOIN public.profiles other
    ON other.id = CASE WHEN s.role = 'customer' THEN s.provider_user_id ELSE s.customer_id END
  LEFT JOIN public.booking_locations bl ON bl.booking_id = s.id
  LEFT JOIN public.booking_family_member_snapshots fm ON fm.booking_id = s.id;
END;
$$;

REVOKE ALL ON FUNCTION public.booking_party_profiles(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.booking_party_profiles(uuid[]) TO authenticated;

NOTIFY pgrst, 'reload schema';