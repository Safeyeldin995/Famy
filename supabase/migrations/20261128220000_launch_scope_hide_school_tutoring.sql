-- Launch scope (PO decision, 28 Nov 2026): Famy launches with babysitting, Quran
-- and music. School tutoring (category `tutoring`: languages, school subjects,
-- homework help) is switched off, not deleted. Turning it back on is one click:
-- admin → الإعدادات → الفئات → «دروس خصوصية» → تفعيل.
--
-- What "off" means everywhere, from one switch (categories.is_active):
--  * marketplace_eligibility_internal: a service in a switched-off category is
--    not active, so search, guest search, provider details, student matching,
--    bookable services and new bookings all skip it. Existing bookings, wallet,
--    reports and history are untouched (the booking trigger runs on INSERT and
--    on changes of provider, service or address only).
--  * provider_tutor_demand_insights: no demand rows for a switched-off category.
--  * Provider onboarding and «add a service» already refuse a switched-off
--    category (provider_save_onboarding_section, provider_request_service,
--    provider_onboarding_submittable check categories.is_active).
-- Both functions are re-derived from their latest definitions on main
-- (20261128130000_quran_music_categories.sql and
-- 20261128153000_tutor_demand_insights.sql); only the category check is added.
-- Signatures and grants are unchanged.

UPDATE public.categories
   SET is_active = false,
       updated_at = now()
 WHERE slug = 'tutoring'
   AND is_active;

-- marketplace_eligibility_internal: re-derived from its latest definition on main; only the category check changes.
CREATE OR REPLACE FUNCTION public.marketplace_eligibility_internal(
  p_provider_id uuid,
  p_service_id uuid DEFAULT NULL,
  p_address_id uuid DEFAULT NULL,
  p_service_mode text DEFAULT 'in_person'
)
RETURNS TABLE (
  provider_id uuid, service_id uuid, service_name_en text, service_name_ar text,
  identity_valid boolean, account_active boolean, verified boolean,
  service_approved boolean, service_active boolean, effective_price numeric,
  minimum_price numeric, maximum_price numeric, price_valid boolean,
  requirements_complete boolean, evidence_approved boolean, zone_covered boolean,
  address_covered boolean, availability_valid boolean, operational_clear boolean,
  is_eligible boolean, failure_reasons text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH mode AS (
    SELECT COALESCE(NULLIF(btrim(p_service_mode), ''), 'in_person') AS service_mode
  ), candidates AS (
    SELECT
      p.*,
      ps.service_id,
      ps.status AS ps_status,
      ps.price_override,
      ps.online_price_override,
      s.name_en AS service_name_en,
      s.name_ar AS service_name_ar,
      s.is_active AS service_is_active,
      cat.is_active AS category_is_active,
      s.online_allowed AS service_online_allowed,
      s.minimum_price,
      s.maximum_price,
      s.provider_pricing_allowed,
      s.fixed_start_time AS service_fixed_start_time,
      s.duration_min AS service_duration_min,
      cat.online_allowed AS category_online_allowed,
      (cat.slug IN ('tutoring', 'quran', 'music')) AS is_tutoring,
      mode.service_mode,
      CASE
        WHEN cat.slug IN ('tutoring', 'quran', 'music') THEN (
          SELECT MIN(
            CASE
              WHEN mode.service_mode = 'online'
                THEN COALESCE(tc.online_session_price, tc.session_price::numeric)
              ELSE tc.session_price::numeric
            END
          )
          FROM public.provider_teaching_capabilities tc
          WHERE tc.provider_id = p.id
            AND tc.service_id = s.id
            AND tc.status = 'approved'
            AND ps.status = 'approved'
            AND (
              CASE
                WHEN mode.service_mode = 'online'
                  THEN COALESCE(tc.online_session_price, tc.session_price::numeric)
                ELSE tc.session_price::numeric
              END
            ) >= COALESCE(s.minimum_price, 0)
            AND (
              s.maximum_price IS NULL
              OR (
                CASE
                  WHEN mode.service_mode = 'online'
                    THEN COALESCE(tc.online_session_price, tc.session_price::numeric)
                  ELSE tc.session_price::numeric
                END
              ) <= s.maximum_price
            )
        )
        WHEN mode.service_mode = 'online'
          THEN COALESCE(ps.online_price_override, ps.price_override)
        ELSE COALESCE(ps.price_override, p.hourly_rate)
      END AS effective_price
    FROM public.providers p
    JOIN public.provider_services ps ON ps.provider_id = p.id
    JOIN public.services s ON s.id = ps.service_id
    JOIN public.categories cat ON cat.id = s.category_id
    CROSS JOIN mode
    WHERE p.id = p_provider_id
      AND (p_service_id IS NULL OR ps.service_id = p_service_id)
      AND mode.service_mode IN ('in_person', 'online')
  ), checks AS (
    SELECT
      c.*,
      EXISTS (
        SELECT 1 FROM public.user_roles r
        WHERE r.user_id = c.profile_id AND r.role = 'provider'
      )
      AND NOT EXISTS (
        SELECT 1 FROM public.user_roles r
        WHERE r.user_id = c.profile_id AND r.role = 'customer'
      ) AS identity_valid,
      (
        c.is_active
        AND c.deleted_at IS NULL
        AND NOT c.vacation_mode
        AND c.onboarding_status = 'APPROVED'
      ) AS account_active,
      (c.is_verified AND c.onboarding_status = 'APPROVED') AS provider_verified,
      (c.ps_status = 'approved') AS service_approved,
      -- A switched-off category (admin → الإعدادات → الفئات) makes its services unavailable.
      (c.service_is_active AND c.category_is_active) AS service_active,
      CASE
        WHEN c.service_mode = 'online' THEN
          c.service_online_allowed
          AND c.category_online_allowed
          AND c.offering_mode IN ('online', 'both')
        ELSE c.offering_mode IN ('in_person', 'both')
      END AS service_mode_allowed,
      CASE
        WHEN c.is_tutoring THEN c.effective_price IS NOT NULL
        ELSE COALESCE(
          c.effective_price > 0
          AND c.effective_price >= COALESCE(c.minimum_price, 0)
          AND (c.maximum_price IS NULL OR c.effective_price <= c.maximum_price)
          AND (
            c.service_mode <> 'online'
            OR (
              c.online_price_override IS NULL
              AND c.price_override IS NULL
            )
            OR c.provider_pricing_allowed
          ),
          false
        )
      END AS price_valid,
      NOT EXISTS (
        SELECT 1 FROM public.service_requirements sr
        WHERE sr.service_id = c.service_id
          AND sr.is_active
          AND sr.required_for_provider_approval
          AND NOT EXISTS (
            SELECT 1 FROM public.provider_requirement_fulfillments f
            WHERE f.provider_id = c.id
              AND f.requirement_id = sr.id
              AND f.status IN ('passed', 'waived')
          )
      ) AS requirements_complete,
      NOT EXISTS (
        SELECT 1 FROM public.service_requirements sr
        WHERE sr.service_id = c.service_id
          AND sr.is_active
          AND sr.required_for_provider_approval
          AND sr.evidence_required
          AND NOT EXISTS (
            SELECT 1 FROM public.provider_requirement_fulfillments f
            WHERE f.provider_id = c.id
              AND f.requirement_id = sr.id
              AND (
                f.status = 'waived'
                OR (
                  f.status = 'passed'
                  AND f.evidence_storage_path IS NOT NULL
                )
              )
          )
      ) AS evidence_approved,
      CASE
        WHEN c.service_mode = 'online' THEN true
        ELSE EXISTS (
          SELECT 1 FROM public.zones z
          JOIN public.zone_services zs
            ON zs.zone_id = z.id AND zs.service_id = c.service_id
          JOIN public.zone_providers zp
            ON zp.zone_id = z.id AND zp.provider_id = c.id
          WHERE z.is_active
        )
      END AS zone_covered,
      CASE
        WHEN c.service_mode = 'online' THEN true
        WHEN p_address_id IS NULL THEN false
        ELSE EXISTS (
          SELECT 1
          FROM public.addresses a
          JOIN public.zones z ON z.is_active AND (
            (
              z.boundary_type = 'polygon'
              AND public.point_in_polygon(a.lat, a.lng, z.polygon)
            )
            OR (
              z.boundary_type = 'circle'
              AND 6371 * acos(LEAST(1, GREATEST(-1,
                cos(radians(a.lat)) * cos(radians(z.center_lat))
                  * cos(radians(z.center_lng) - radians(a.lng))
                + sin(radians(a.lat)) * sin(radians(z.center_lat))
              ))) <= z.radius_km
            )
          )
          JOIN public.zone_services zs
            ON zs.zone_id = z.id AND zs.service_id = c.service_id
          JOIN public.zone_providers zp
            ON zp.zone_id = z.id AND zp.provider_id = c.id
          WHERE a.id = p_address_id
            AND a.lat IS NOT NULL
            AND a.lng IS NOT NULL
        )
      END AS address_covered,
      EXISTS (
        SELECT 1 FROM public.availability_rules ar
        WHERE ar.provider_id = c.id
          AND ar.end_time > ar.start_time
          AND (
            c.service_fixed_start_time IS NULL
            OR (
              ar.start_time <= c.service_fixed_start_time
              AND ar.end_time::interval >= c.service_fixed_start_time::interval
                + make_interval(mins => COALESCE(c.service_duration_min, 0))
            )
          )
      ) AS availability_valid,
      NOT EXISTS (
        SELECT 1 FROM public.provider_incidents pi
        WHERE pi.provider_id = c.id
          AND pi.status IN ('open', 'investigating')
          AND pi.severity IN ('high', 'critical')
      ) AS operational_clear,
      (c.onboarding_status <> 'SUSPENDED') AS not_suspended,
      (
        NOT EXISTS (
          SELECT 1
          FROM public.services s_bs
          JOIN public.categories cat_bs ON cat_bs.id = s_bs.category_id
          WHERE s_bs.id = c.service_id AND cat_bs.slug = 'babysitting'
        )
        OR (
          c.max_children_per_booking IS NOT NULL
          AND EXISTS (
            SELECT 1 FROM public.provider_age_group_capabilities ag
            WHERE ag.provider_id = c.id
          )
        )
      ) AS babysitting_bookable
    FROM candidates c
  ), final AS (
    SELECT
      x.*,
      (
        x.identity_valid
        AND x.account_active
        AND x.provider_verified
        AND x.service_approved
        AND x.service_active
        AND x.service_mode_allowed
        AND x.price_valid
        AND x.requirements_complete
        AND x.evidence_approved
        AND x.zone_covered
        AND (x.service_mode = 'online' OR p_address_id IS NULL OR x.address_covered)
        AND x.availability_valid
        AND x.operational_clear
        AND x.not_suspended
        AND x.babysitting_bookable
      ) AS eligible
    FROM checks x
  )
  SELECT
    f.id,
    f.service_id,
    f.service_name_en,
    f.service_name_ar,
    f.identity_valid,
    f.account_active,
    f.provider_verified AS verified,
    f.service_approved,
    f.service_active,
    f.effective_price,
    f.minimum_price,
    f.maximum_price,
    f.price_valid,
    f.requirements_complete,
    f.evidence_approved,
    f.zone_covered,
    f.address_covered,
    f.availability_valid,
    f.operational_clear,
    f.eligible,
    array_remove(ARRAY[
      CASE WHEN NOT f.identity_valid
        THEN 'Identity conflict or missing Provider role' END,
      CASE WHEN NOT f.account_active
        THEN 'Provider account is inactive, not approved, deleted, or in vacation mode' END,
      CASE WHEN NOT f.provider_verified
        THEN 'Provider is not verified or onboarding is not approved' END,
      CASE WHEN NOT f.not_suspended THEN 'Provider is suspended' END,
      CASE WHEN f.ps_status = 'rejected'
        THEN 'Provider-service relationship was rejected by admin' END,
      CASE WHEN f.ps_status = 'pending'
        THEN 'Provider-service relationship is pending admin approval' END,
      CASE WHEN f.ps_status NOT IN ('approved', 'pending', 'rejected')
        THEN 'Provider-service relationship is not approved' END,
      CASE WHEN NOT f.service_active
        THEN 'Service is inactive or hidden from Customers' END,
      CASE WHEN f.service_mode = 'online' AND NOT f.category_online_allowed
        THEN 'This category is not enabled for online sessions' END,
      CASE WHEN f.service_mode = 'online' AND NOT f.service_online_allowed
        THEN 'This service is not enabled for online sessions' END,
      CASE
        WHEN f.service_mode = 'online'
          AND f.offering_mode NOT IN ('online', 'both')
          THEN 'Provider does not offer online sessions'
        WHEN f.service_mode = 'in_person'
          AND f.offering_mode NOT IN ('in_person', 'both')
          THEN 'Provider does not offer in-person sessions'
      END,
      CASE WHEN NOT f.price_valid THEN
        CASE WHEN f.is_tutoring
          THEN 'No approved teaching subject with a valid session price'
          ELSE 'Provider price is missing or outside Admin limits'
        END
      END,
      CASE WHEN NOT f.requirements_complete
        THEN 'Mandatory Provider requirements are incomplete' END,
      CASE WHEN NOT f.evidence_approved
        THEN 'Required evidence is missing or not approved' END,
      CASE WHEN f.service_mode = 'in_person' AND NOT f.zone_covered
        THEN 'Active Provider and Service zone coverage is missing' END,
      CASE
        WHEN f.service_mode = 'in_person'
          AND p_address_id IS NOT NULL
          AND NOT f.address_covered
          THEN 'Customer address is outside applicable active coverage'
      END,
      CASE WHEN NOT f.availability_valid THEN
        CASE WHEN f.service_fixed_start_time IS NOT NULL
          THEN 'Working hours do not cover this package''s fixed time'
          ELSE 'Provider has no valid availability'
        END
      END,
      CASE WHEN NOT f.operational_clear
        THEN 'Provider has a blocking operational incident' END,
      CASE WHEN NOT f.babysitting_bookable
        THEN 'Babysitting maximum children or age-group capabilities are not declared' END
    ], NULL)::text[]
  FROM final f;
$$;


CREATE OR REPLACE FUNCTION public.provider_tutor_demand_insights()
RETURNS TABLE (
  service_id uuid,
  service_slug text,
  service_name_ar text,
  service_name_en text,
  subject_id uuid,
  subject_code text,
  subject_name_ar text,
  subject_name_en text,
  curriculum_id uuid,
  curriculum_code text,
  curriculum_name_ar text,
  curriculum_name_en text,
  level_id uuid,
  level_code text,
  level_label_ar text,
  level_label_en text,
  service_mode text,
  governorate_code text,
  students bigint,
  last_requested_at timestamptz,
  teaches_subject boolean,
  capability_status text,
  mode_fits boolean,
  near_me boolean
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_provider public.providers%ROWTYPE;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Sign in required.' USING ERRCODE = '42501';
  END IF;

  SELECT p.* INTO v_provider
    FROM public.providers p
   WHERE p.profile_id = v_uid
     AND p.onboarding_status = 'APPROVED'
   LIMIT 1;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'DEMAND_PROVIDER_NOT_APPROVED' USING ERRCODE = '42501';
  END IF;

  RETURN QUERY
  WITH open_demand AS (
    SELECT d.service_id, d.subject_id, d.curriculum_id, d.level_id, d.service_mode,
           CASE WHEN d.service_mode = 'in_person' THEN d.governorate_code END AS governorate_code,
           d.customer_id, d.family_member_id, d.created_at
      FROM public.tutor_demand_requests d
      JOIN public.services s ON s.id = d.service_id AND s.is_active
      -- Only demand for services whose category is on (school tutoring is off at launch).
      JOIN public.categories cat ON cat.id = s.category_id AND cat.is_active
     WHERE d.notified_at IS NULL
       AND d.created_at > now() - interval '90 days'
  ),
  place_counts AS (
    -- Distinct customers per exact place, so a governorate is only shown
    -- when it cannot point at a single family.
    SELECT o.service_id, o.subject_id, o.curriculum_id, o.level_id, o.service_mode,
           o.governorate_code, count(DISTINCT o.customer_id) AS place_customers
      FROM open_demand o
     GROUP BY o.service_id, o.subject_id, o.curriculum_id, o.level_id, o.service_mode,
              o.governorate_code
  ),
  by_place AS (
    SELECT o.*, pc.place_customers
      FROM open_demand o
      JOIN place_counts pc
        ON pc.service_id = o.service_id
       AND pc.subject_id IS NOT DISTINCT FROM o.subject_id
       AND pc.curriculum_id IS NOT DISTINCT FROM o.curriculum_id
       AND pc.level_id IS NOT DISTINCT FROM o.level_id
       AND pc.service_mode = o.service_mode
       AND pc.governorate_code IS NOT DISTINCT FROM o.governorate_code
  ),
  safe AS (
    SELECT b.service_id, b.subject_id, b.curriculum_id, b.level_id, b.service_mode,
           CASE WHEN b.place_customers >= 2 THEN b.governorate_code END AS governorate_code,
           b.customer_id, b.family_member_id, b.created_at
      FROM by_place b
  ),
  buckets AS (
    SELECT sf.service_id, sf.subject_id, sf.curriculum_id, sf.level_id, sf.service_mode,
           sf.governorate_code,
           count(DISTINCT (sf.customer_id, sf.family_member_id))::bigint AS students,
           max(sf.created_at) AS last_requested_at
      FROM safe sf
     GROUP BY sf.service_id, sf.subject_id, sf.curriculum_id, sf.level_id,
              sf.service_mode, sf.governorate_code
  )
  SELECT x.* FROM (
  SELECT bk.service_id, s.slug, s.name_ar, s.name_en,
         bk.subject_id, ts.code, ts.name_ar, ts.name_en,
         bk.curriculum_id, c.code, c.name_ar, c.name_en,
         bk.level_id, l.code,
         CASE WHEN l.id IS NULL THEN NULL
              ELSE public.teaching_level_label(l.code, c.level_label_style, 'ar', l.name_ar) END,
         CASE WHEN l.id IS NULL THEN NULL
              ELSE public.teaching_level_label(l.code, c.level_label_style, 'en', l.name_en) END,
         bk.service_mode,
         bk.governorate_code,
         bk.students,
         bk.last_requested_at,
         EXISTS (
           SELECT 1 FROM public.provider_teaching_capabilities ptc
            WHERE ptc.provider_id = v_provider.id
              AND ptc.service_id = bk.service_id
              AND ptc.subject_id IS NOT DISTINCT FROM bk.subject_id
              AND ptc.status IN ('approved', 'pending')
         ) AS teaches_subject,
         (
           SELECT ptc.status FROM public.provider_teaching_capabilities ptc
            WHERE ptc.provider_id = v_provider.id
              AND ptc.service_id = bk.service_id
              AND ptc.subject_id IS NOT DISTINCT FROM bk.subject_id
              AND ptc.curriculum_id IS NOT DISTINCT FROM bk.curriculum_id
              AND ptc.level_id IS NOT DISTINCT FROM bk.level_id
            ORDER BY CASE ptc.status WHEN 'approved' THEN 0 WHEN 'pending' THEN 1 ELSE 2 END
            LIMIT 1
         ) AS capability_status,
         CASE bk.service_mode
           WHEN 'online' THEN COALESCE(v_provider.offering_mode, 'in_person') IN ('online', 'both')
           ELSE COALESCE(v_provider.offering_mode, 'in_person') IN ('in_person', 'both')
         END AS mode_fits,
         (bk.service_mode = 'in_person'
           AND bk.governorate_code IS NOT NULL
           AND bk.governorate_code = v_provider.governorate) AS near_me
    FROM buckets bk
    JOIN public.services s ON s.id = bk.service_id
    LEFT JOIN public.teaching_subjects ts ON ts.id = bk.subject_id
    LEFT JOIN public.teaching_curricula c ON c.id = bk.curriculum_id
    LEFT JOIN public.teaching_levels l ON l.id = bk.level_id
  ) x
  -- What this tutor can take right away first, so the cap never hides it.
  ORDER BY (x.teaches_subject AND x.mode_fits) DESC, (x.near_me AND x.mode_fits) DESC,
           x.students DESC, x.last_requested_at DESC
  LIMIT 50;
END;
$$;
