-- Babysitting bookings: several children, extra-child price, and the details
-- the sitter needs (PO decision, 1 Dec 2026).
--
-- 1. A sitter sets an extra hourly price for each extra child
--    (providers.babysitting_extra_child_price) and may declare experience with
--    special needs (providers.special_needs_experience). Existing sitters get
--    0 and false, so nothing changes for them.
-- 2. A babysitting booking may hold several of the customer's own children,
--    never more than the sitter's max_children_per_booking, and every child's
--    age group must be one the sitter takes (provider_age_group_capabilities,
--    already enforced for one child by assert_babysitting_booking_eligible).
--    A sitter with no age groups takes no children; sitters who offer
--    babysitting with no groups yet are given all groups once, below.
--    Ages are worked out on the Cairo date of the booking start.
-- 3. The server prices it:
--      subtotal = base price + extra_child_price × (children − 1) × hours
--    It also applies to fixed packages: extra × (children − 1) × package hours.
--    The extra price is capped at the hourly babysitting service's maximum
--    price, can be changed only through provider_set_babysitting_terms, and is
--    read from the sitter's row at insert and snapshotted
--    on the booking, so VAT, promos, commission, launch commission, the
--    guarantee, wallet and refunds all work on the one stored total.
-- 4. The booking stores what the parent asked for (tasks, who is home, pets,
--    and a per-child special-needs flag). Child names and health notes are
--    copied to booking_children, which the assigned sitter can read only once
--    the booking is confirmed (same rule as booking_family_member_snapshots).
--
-- create_booking keeps every existing argument and gains two optional ones,
-- p_children and p_babysitting_details, so older app versions keep working.
-- Functions are changed in place from their live definitions, with each
-- anchor asserted to appear exactly once. Re-runnable.

-- ---------------------------------------------------------------------------
-- Columns
ALTER TABLE public.providers
  ADD COLUMN IF NOT EXISTS babysitting_extra_child_price numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS special_needs_experience boolean NOT NULL DEFAULT false;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'providers_babysitting_extra_child_price_range'
       AND conrelid = 'public.providers'::regclass
  ) THEN
    ALTER TABLE public.providers
      ADD CONSTRAINT providers_babysitting_extra_child_price_range
      CHECK (babysitting_extra_child_price >= 0 AND babysitting_extra_child_price <= 2000);
  END IF;
END
$$;

ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS child_count smallint NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS extra_child_price_per_hour numeric(10,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS babysitting_details jsonb;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'bookings_child_count_range'
       AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_child_count_range CHECK (child_count BETWEEN 1 AND 20);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'bookings_extra_child_price_range'
       AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_extra_child_price_range
      CHECK (extra_child_price_per_hour >= 0 AND extra_child_price_per_hour <= 2000);
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
     WHERE conname = 'bookings_babysitting_details_object'
       AND conrelid = 'public.bookings'::regclass
  ) THEN
    ALTER TABLE public.bookings
      ADD CONSTRAINT bookings_babysitting_details_object
      CHECK (babysitting_details IS NULL OR jsonb_typeof(babysitting_details) = 'object');
  END IF;
END
$$;

COMMENT ON COLUMN public.bookings.child_count IS
  'Children in this booking (babysitting). 1 for every other service.';
COMMENT ON COLUMN public.bookings.extra_child_price_per_hour IS
  'Sitter''s extra hourly price per child after the first, copied at booking time.';
COMMENT ON COLUMN public.bookings.babysitting_details IS
  'What the parent asked for: tasks, home_presence, pets, children[{position, age_months, age_group, special_needs}]. No names or health notes (those are in booking_children).';

-- ---------------------------------------------------------------------------
-- Children of a booking (snapshot at booking time)
CREATE TABLE IF NOT EXISTS public.booking_children (
  booking_id uuid NOT NULL REFERENCES public.bookings(id) ON DELETE CASCADE,
  position smallint NOT NULL CHECK (position BETWEEN 1 AND 20),
  family_member_id uuid REFERENCES public.family_members(id) ON DELETE SET NULL,
  full_name text,
  date_of_birth date,
  gender text,
  allergies text,
  medical_notes text,
  special_needs boolean NOT NULL DEFAULT false,
  special_needs_note text CHECK (special_needs_note IS NULL OR char_length(special_needs_note) <= 300),
  emergency_contact_name text,
  emergency_contact_phone text,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (booking_id, position)
);

CREATE UNIQUE INDEX IF NOT EXISTS booking_children_booking_member_key
  ON public.booking_children (booking_id, family_member_id)
  WHERE family_member_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_booking_children_family_member_id
  ON public.booking_children (family_member_id);

ALTER TABLE public.booking_children ENABLE ROW LEVEL SECURITY;

REVOKE ALL PRIVILEGES ON TABLE public.booking_children FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.booking_children TO authenticated;
GRANT ALL PRIVILEGES ON TABLE public.booking_children TO service_role;

DROP POLICY IF EXISTS booking_children_admin_all ON public.booking_children;
CREATE POLICY booking_children_admin_all ON public.booking_children
  FOR ALL TO authenticated
  USING (public.has_role((SELECT auth.uid()), 'admin'::public.app_role))
  WITH CHECK (public.has_role((SELECT auth.uid()), 'admin'::public.app_role));

DROP POLICY IF EXISTS booking_children_customer_read ON public.booking_children;
CREATE POLICY booking_children_customer_read ON public.booking_children
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1 FROM public.bookings b
     WHERE b.id = booking_children.booking_id
       AND b.customer_id = (SELECT auth.uid())
  ));

-- The sitter sees names and health notes only once she has the booking.
DROP POLICY IF EXISTS booking_children_provider_read ON public.booking_children;
CREATE POLICY booking_children_provider_read ON public.booking_children
  FOR SELECT TO authenticated
  USING (EXISTS (
    SELECT 1
      FROM public.bookings b
      JOIN public.providers p ON p.id = b.provider_id
     WHERE b.id = booking_children.booking_id
       AND p.profile_id = (SELECT auth.uid())
       AND b.status = ANY (ARRAY[
         'confirmed'::public.booking_status,
         'on_the_way'::public.booking_status,
         'arrived'::public.booking_status,
         'arrival_confirmed'::public.booking_status,
         'in_progress'::public.booking_status,
         'completion_requested'::public.booking_status
       ])
  ));

-- ---------------------------------------------------------------------------
-- Booking children, extra price and details never change after the booking.
CREATE OR REPLACE FUNCTION public.tg_lock_booking_children_terms()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.child_count IS DISTINCT FROM OLD.child_count
     OR NEW.extra_child_price_per_hour IS DISTINCT FROM OLD.extra_child_price_per_hour
     OR NEW.babysitting_details IS DISTINCT FROM OLD.babysitting_details THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Booking children and details cannot change.'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.tg_lock_booking_children_terms() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trg_lock_booking_children_terms ON public.bookings;
CREATE TRIGGER trg_lock_booking_children_terms
  BEFORE UPDATE OF child_count, extra_child_price_per_hour, babysitting_details ON public.bookings
  FOR EACH ROW EXECUTE FUNCTION public.tg_lock_booking_children_terms();

-- ---------------------------------------------------------------------------
-- What the parent asked for, validated. Returns the stored shape without the
-- children list (create_booking adds it from the database).
CREATE OR REPLACE FUNCTION public.babysitting_details_normalize(p_details jsonb, p_children uuid[])
RETURNS jsonb
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_tasks text[] := '{}';
  v_pets text[] := '{}';
  v_presence text;
  v_item jsonb;
  v_value text;
  v_member uuid;
  v_note text;
  v_needs jsonb := '[]'::jsonb;
  v_seen uuid[] := '{}';
BEGIN
  IF p_details IS NULL OR jsonb_typeof(p_details) = 'null' THEN
    RETURN NULL;
  END IF;
  IF jsonb_typeof(p_details) <> 'object' THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM jsonb_object_keys(p_details) k
     WHERE k NOT IN ('tasks', 'home_presence', 'pets', 'special_needs')
  ) THEN
    RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
  END IF;

  IF p_details ? 'tasks' THEN
    IF jsonb_typeof(p_details->'tasks') <> 'array' THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
    END IF;
    FOR v_value IN SELECT jsonb_array_elements_text(p_details->'tasks') LOOP
      IF v_value NOT IN ('food', 'sleep', 'homework', 'play', 'bath', 'school_pickup') THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
      END IF;
      IF NOT v_value = ANY (v_tasks) THEN
        v_tasks := v_tasks || v_value;
      END IF;
    END LOOP;
  END IF;

  IF p_details ? 'home_presence' AND jsonb_typeof(p_details->'home_presence') <> 'null' THEN
    v_presence := p_details->>'home_presence';
    IF v_presence NOT IN ('alone', 'family_present') THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_details ? 'pets' THEN
    IF jsonb_typeof(p_details->'pets') <> 'array' THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
    END IF;
    FOR v_value IN SELECT jsonb_array_elements_text(p_details->'pets') LOOP
      IF v_value NOT IN ('none', 'cats', 'dogs', 'other') THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
      END IF;
      IF NOT v_value = ANY (v_pets) THEN
        v_pets := v_pets || v_value;
      END IF;
    END LOOP;
    IF 'none' = ANY (v_pets) AND cardinality(v_pets) > 1 THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
    END IF;
  END IF;

  IF p_details ? 'special_needs' THEN
    IF jsonb_typeof(p_details->'special_needs') <> 'array' THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
    END IF;
    IF jsonb_array_length(p_details->'special_needs') > 20 THEN
      RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Too many special needs entries.' USING ERRCODE = '23514';
    END IF;
    FOR v_item IN SELECT jsonb_array_elements(p_details->'special_needs') LOOP
      IF jsonb_typeof(v_item) <> 'object' OR NOT (v_item ? 'family_member_id') THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
      END IF;
      BEGIN
        v_member := (v_item->>'family_member_id')::uuid;
      EXCEPTION WHEN OTHERS THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Invalid babysitting details.' USING ERRCODE = '23514';
      END;
      IF p_children IS NULL OR NOT v_member = ANY (p_children) THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Special needs must be for a child in this booking.' USING ERRCODE = '23514';
      END IF;
      IF v_member = ANY (v_seen) THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Each child can have one special needs entry.' USING ERRCODE = '23514';
      END IF;
      v_seen := v_seen || v_member;
      v_note := NULLIF(btrim(COALESCE(v_item->>'note', '')), '');
      IF v_note IS NOT NULL AND char_length(v_note) > 300 THEN
        RAISE EXCEPTION 'BOOKING_INVALID_BOOKING_REQUEST: Special needs note is too long.' USING ERRCODE = '23514';
      END IF;
      v_needs := v_needs || jsonb_build_array(jsonb_build_object('family_member_id', v_member, 'note', v_note));
    END LOOP;
  END IF;

  RETURN jsonb_build_object(
    'tasks', to_jsonb(v_tasks),
    'home_presence', v_presence,
    'pets', to_jsonb(v_pets),
    'special_needs', v_needs
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.babysitting_details_normalize(jsonb, uuid[]) FROM PUBLIC, anon, authenticated;

-- ---------------------------------------------------------------------------
-- create_booking: two new optional arguments, children checks, children rows.
DO $do$
DECLARE
  v_old regprocedure;
  v_def text;
  v_marker constant text := 'p_babysitting_details';

  -- Asserts the anchor is in v_def exactly once, then replaces it.
  v_anchor text;
  v_new text;
BEGIN
  IF to_regprocedure(
    'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb,jsonb)'
  ) IS NOT NULL THEN
    RETURN; -- elder care extended overload already includes babysitting booking details
  END IF;
  IF to_regprocedure('public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb)') IS NOT NULL THEN
    RETURN; -- already applied
  END IF;

  v_old := 'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text)'::regprocedure;
  v_def := pg_get_functiondef(v_old);
  IF position(v_marker IN v_def) > 0 THEN
    RAISE EXCEPTION 'babysitting details: create_booking already mentions %', v_marker;
  END IF;

  -- 1. Signature
  v_anchor := E'p_service_mode text DEFAULT \'in_person\'::text)';
  v_new := E'p_service_mode text DEFAULT \'in_person\'::text, p_children uuid[] DEFAULT NULL::uuid[], p_babysitting_details jsonb DEFAULT NULL::jsonb)';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: signature anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  -- 2. Declarations
  v_anchor := E'  v_learner_audience text;\nBEGIN\n';
  v_new := E'  v_learner_audience text;\n'
    || E'  v_bs_children uuid[];\n'
    || E'  v_bs_details jsonb;\n'
    || E'  v_bs_max integer;\n'
    || E'  v_bs_child uuid;\n'
    || E'  v_bs_position integer;\n'
    || E'  v_bs_fm RECORD;\n'
    || E'  v_bs_months integer;\n'
    || E'  v_bs_group text;\n'
    || E'  v_bs_summary jsonb := \'[]\'::jsonb;\n'
    || E'  v_bs_needs jsonb;\n'
    || E'BEGIN\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: declaration anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  -- 3. Right after the category is read, BEFORE the supervision and online-age
  --    checks: cap the inputs, allow a children list only for babysitting, and
  --    put the first child in family_member_id so every later check sees it.
  v_anchor := E'  JOIN public.categories cat ON cat.id = s.category_id\n  WHERE s.id = p_service_id;\n';
  v_new := v_anchor
    || E'\n'
    || E'  -- Input limits first, before any dedupe or fingerprint work.\n'
    || E'  IF cardinality(p_children) > 20 THEN\n'
    || E'    RAISE EXCEPTION \'BOOKING_INVALID_BOOKING_REQUEST: Too many children in one request.\'\n'
    || E'      USING ERRCODE = \'23514\';\n'
    || E'  END IF;\n'
    || E'  IF jsonb_typeof(p_babysitting_details) = \'object\'\n'
    || E'     AND jsonb_typeof(p_babysitting_details->\'special_needs\') = \'array\'\n'
    || E'     AND jsonb_array_length(p_babysitting_details->\'special_needs\') > 20 THEN\n'
    || E'    RAISE EXCEPTION \'BOOKING_INVALID_BOOKING_REQUEST: Too many special needs entries.\'\n'
    || E'      USING ERRCODE = \'23514\';\n'
    || E'  END IF;\n'
    || E'  -- A children list is babysitting only: any other service keeps using\n'
    || E'  -- p_family_member_id, so the online age and supervision rules always see it.\n'
    || E'  IF cardinality(p_children) > 0 AND v_category_slug IS DISTINCT FROM \'babysitting\' THEN\n'
    || E'    RAISE EXCEPTION \'BOOKING_INVALID_BOOKING_REQUEST: A children list is only for babysitting.\'\n'
    || E'      USING ERRCODE = \'23514\';\n'
    || E'  END IF;\n'
    || E'  IF p_babysitting_details IS NOT NULL AND jsonb_typeof(p_babysitting_details) <> \'null\'\n'
    || E'     AND v_category_slug IS DISTINCT FROM \'babysitting\' THEN\n'
    || E'    RAISE EXCEPTION \'BOOKING_INVALID_BOOKING_REQUEST: Babysitting details are only for babysitting.\'\n'
    || E'      USING ERRCODE = \'23514\';\n'
    || E'  END IF;\n'
    || E'  IF v_category_slug = \'babysitting\' THEN\n'
    || E'    IF cardinality(p_children) > 0 THEN\n'
    || E'      SELECT array_agg(c ORDER BY ord) INTO v_bs_children\n'
    || E'        FROM (\n'
    || E'          SELECT c, min(ord) AS ord\n'
    || E'            FROM unnest(p_children) WITH ORDINALITY AS u(c, ord)\n'
    || E'           WHERE c IS NOT NULL\n'
    || E'           GROUP BY c\n'
    || E'        ) d;\n'
    || E'      IF v_bs_children IS NULL OR cardinality(v_bs_children) <> cardinality(p_children) THEN\n'
    || E'        RAISE EXCEPTION \'BOOKING_INVALID_BOOKING_REQUEST: Each child can be chosen once.\'\n'
    || E'          USING ERRCODE = \'23514\';\n'
    || E'      END IF;\n'
    || E'      IF p_family_member_id IS NOT NULL AND p_family_member_id IS DISTINCT FROM v_bs_children[1] THEN\n'
    || E'        RAISE EXCEPTION \'BOOKING_INVALID_BOOKING_REQUEST: The first child must match the booking family member.\'\n'
    || E'          USING ERRCODE = \'23514\';\n'
    || E'      END IF;\n'
    || E'      p_family_member_id := v_bs_children[1];\n'
    || E'    ELSIF p_family_member_id IS NOT NULL THEN\n'
    || E'      v_bs_children := ARRAY[p_family_member_id];\n'
    || E'    END IF;\n'
    || E'    v_bs_details := public.babysitting_details_normalize(p_babysitting_details, v_bs_children);\n'
    || E'  END IF;\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: category anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  -- 4. Several children or details change the request, so they join the
  --    fingerprint. A one-child booking without details keeps the old value.
  v_anchor := E'    v_mode\n  );\n\n  PERFORM pg_advisory_xact_lock(\n';
  v_new := E'    v_mode\n  );\n'
    || E'  IF cardinality(v_bs_children) > 1 OR v_bs_details IS NOT NULL THEN\n'
    || E'    v_fingerprint := v_fingerprint || \':bs:\' || md5(\n'
    || E'      COALESCE(array_to_string(v_bs_children, \',\'), \'\') || \'|\' || COALESCE(v_bs_details::text, \'\')\n'
    || E'    );\n'
    || E'  END IF;\n'
    || E'\n  PERFORM pg_advisory_xact_lock(\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: lock anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  -- 5. After the replay check: count, ownership and the sitter's age groups for
  --    every child, plus the summary the sitter sees before accepting.
  v_anchor := E'  -- #655: a language tutor''s audience (kids / adults / all) holds at booking too.\n';
  v_new := E'  IF v_category_slug = \'babysitting\' AND v_bs_children IS NOT NULL THEN\n'
    || E'    SELECT max_children_per_booking INTO v_bs_max\n'
    || E'      FROM public.providers WHERE id = p_provider_id;\n'
    || E'    IF v_bs_max IS NOT NULL AND cardinality(v_bs_children) > v_bs_max THEN\n'
    || E'      RAISE EXCEPTION \'BOOKING_TOO_MANY_CHILDREN: This sitter takes up to % children per booking.\', v_bs_max\n'
    || E'        USING ERRCODE = \'23514\';\n'
    || E'    END IF;\n'
    || E'    v_bs_position := 0;\n'
    || E'    FOREACH v_bs_child IN ARRAY v_bs_children LOOP\n'
    || E'      v_bs_position := v_bs_position + 1;\n'
    || E'      SELECT * INTO v_bs_fm FROM public.family_members WHERE id = v_bs_child;\n'
    || E'      IF NOT FOUND OR v_bs_fm.customer_id IS DISTINCT FROM v_uid THEN\n'
    || E'        RAISE EXCEPTION \'BOOKING_UNAUTHORIZED: Selected family member does not belong to this customer.\'\n'
    || E'          USING ERRCODE = \'42501\';\n'
    || E'      END IF;\n'
    || E'      IF v_bs_fm.date_of_birth IS NOT NULL THEN\n'
    || E'        v_bs_months := (\n'
    || E'          EXTRACT(YEAR FROM age((p_start_at AT TIME ZONE \'Africa/Cairo\')::date, v_bs_fm.date_of_birth)) * 12\n'
    || E'          + EXTRACT(MONTH FROM age((p_start_at AT TIME ZONE \'Africa/Cairo\')::date, v_bs_fm.date_of_birth))\n'
    || E'        )::int;\n'
    || E'        v_bs_group := public.child_age_group_for_months(v_bs_months);\n'
    || E'        -- A sitter with no age groups takes no children.\n'
    || E'        IF v_bs_group IS NOT NULL AND NOT EXISTS (\n'
    || E'          SELECT 1 FROM public.provider_age_group_capabilities ag\n'
    || E'           WHERE ag.provider_id = p_provider_id AND ag.age_group_code = v_bs_group\n'
    || E'        ) THEN\n'
    || E'          RAISE EXCEPTION \'BOOKING_CHILD_AGE_NOT_ACCEPTED: This sitter does not take children of this age.\'\n'
    || E'            USING ERRCODE = \'23514\';\n'
    || E'        END IF;\n'
    || E'      ELSE\n'
    || E'        v_bs_months := NULL;\n'
    || E'        v_bs_group := NULL;\n'
    || E'      END IF;\n'
    || E'      -- Ownership, active, birth date and age range: the same rule (and the\n'
    || E'      -- same Cairo date) as the one-child check.\n'
    || E'      PERFORM public.assert_babysitting_booking_eligible(\n'
    || E'        p_provider_id, p_service_id, v_uid, v_bs_child, p_start_at\n'
    || E'      );\n'
    || E'      v_bs_summary := v_bs_summary || jsonb_build_array(jsonb_build_object(\n'
    || E'        \'position\', v_bs_position,\n'
    || E'        \'age_months\', v_bs_months,\n'
    || E'        \'age_group\', v_bs_group,\n'
    || E'        \'special_needs\', EXISTS (\n'
    || E'          SELECT 1 FROM jsonb_array_elements(COALESCE(v_bs_details->\'special_needs\', \'[]\'::jsonb)) n\n'
    || E'           WHERE (n->>\'family_member_id\')::uuid = v_bs_child\n'
    || E'        )\n'
    || E'      ));\n'
    || E'    END LOOP;\n'
    || E'  END IF;\n'
    || E'\n'
    || E'  -- #655: a language tutor''s audience (kids / adults / all) holds at booking too.\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: audience anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  -- 6. Insert columns
  v_anchor := E'      supervision_mode,\n      service_mode\n    ) VALUES (\n';
  v_new := E'      supervision_mode,\n      service_mode,\n      child_count,\n      babysitting_details\n    ) VALUES (\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: insert columns anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  -- 7. Insert values, then the children rows for a new booking.
  v_anchor := E'      v_supervision,\n      v_mode\n    )\n    RETURNING id INTO v_booking_id;\n    v_created := true;\n';
  v_new := E'      v_supervision,\n      v_mode,\n'
    || E'      CASE WHEN v_category_slug = \'babysitting\' THEN GREATEST(COALESCE(cardinality(v_bs_children), 1), 1) ELSE 1 END,\n'
    || E'      CASE\n'
    || E'        WHEN v_category_slug = \'babysitting\' AND v_bs_details IS NOT NULL THEN\n'
    || E'          jsonb_build_object(\n'
    || E'            \'tasks\', v_bs_details->\'tasks\',\n'
    || E'            \'home_presence\', v_bs_details->\'home_presence\',\n'
    || E'            \'pets\', v_bs_details->\'pets\',\n'
    || E'            \'children\', v_bs_summary\n'
    || E'          )\n'
    || E'        WHEN v_category_slug = \'babysitting\' AND cardinality(v_bs_children) > 1 THEN\n'
    || E'          jsonb_build_object(\'children\', v_bs_summary)\n'
    || E'        ELSE NULL\n'
    || E'      END\n'
    || E'    )\n    RETURNING id INTO v_booking_id;\n    v_created := true;\n'
    || E'\n'
    || E'    IF v_category_slug = \'babysitting\' AND v_bs_children IS NOT NULL THEN\n'
    || E'      v_bs_position := 0;\n'
    || E'      FOREACH v_bs_child IN ARRAY v_bs_children LOOP\n'
    || E'        v_bs_position := v_bs_position + 1;\n'
    || E'        SELECT n INTO v_bs_needs\n'
    || E'          FROM jsonb_array_elements(COALESCE(v_bs_details->\'special_needs\', \'[]\'::jsonb)) n\n'
    || E'         WHERE (n->>\'family_member_id\')::uuid = v_bs_child\n'
    || E'         LIMIT 1;\n'
    || E'        INSERT INTO public.booking_children (\n'
    || E'          booking_id, position, family_member_id, full_name, date_of_birth, gender,\n'
    || E'          allergies, medical_notes, special_needs, special_needs_note,\n'
    || E'          emergency_contact_name, emergency_contact_phone\n'
    || E'        )\n'
    || E'        SELECT v_booking_id, v_bs_position, fm.id, fm.full_name, fm.date_of_birth, fm.gender,\n'
    || E'               fm.allergies, fm.medical_notes, v_bs_needs IS NOT NULL, v_bs_needs->>\'note\',\n'
    || E'               fm.emergency_contact_name, fm.emergency_contact_phone\n'
    || E'          FROM public.family_members fm\n'
    || E'         WHERE fm.id = v_bs_child;\n'
    || E'        v_bs_needs := NULL;\n'
    || E'      END LOOP;\n'
    || E'    END IF;\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: insert values anchor not found exactly once';
  END IF;
  v_def := replace(v_def, v_anchor, v_new);

  EXECUTE format('DROP FUNCTION %s', v_old);
  EXECUTE v_def;
END
$do$;

DO $do$
BEGIN
  IF to_regprocedure(
    'public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb)'
  ) IS NOT NULL THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb) FROM PUBLIC, anon';
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.create_booking(uuid,uuid,uuid,timestamp with time zone,timestamp with time zone,uuid,uuid,text,uuid,jsonb,uuid,text,text,text,text,text,uuid[],jsonb) TO authenticated, service_role';
  END IF;
END
$do$;

-- ---------------------------------------------------------------------------
-- Pricing: the extra-child price is read from the sitter's row on the server.
DO $do$
DECLARE
  v_def text;
  v_anchor text;
  v_new text;
  v_marker constant text := 'extra_child_price_per_hour';
BEGIN
  v_def := pg_get_functiondef('public.tg_validate_booking_service()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN; -- already applied
  END IF;

  v_anchor := E'    ELSE\n      v_expected_subtotal := v_rate;\n    END IF;\n  END IF;\n\n  IF NOT v_rpc_insert\n';
  v_new := E'    ELSE\n      v_expected_subtotal := v_rate;\n    END IF;\n  END IF;\n'
    || E'\n'
    || E'  -- Babysitting: extra hourly price for each child after the first, read\n'
    || E'  -- from the sitter''s row and kept on the booking.\n'
    || E'  IF v_category_slug = \'babysitting\' THEN\n'
    || E'    NEW.child_count := GREATEST(COALESCE(NEW.child_count, 1), 1);\n'
    || E'    NEW.extra_child_price_per_hour := COALESCE((\n'
    || E'      SELECT p.babysitting_extra_child_price FROM public.providers p WHERE p.id = NEW.provider_id\n'
    || E'    ), 0);\n'
    || E'    IF NEW.child_count > 1 AND NEW.extra_child_price_per_hour > COALESCE((\n'
    || E'      SELECT s_cap.maximum_price FROM public.services s_cap WHERE s_cap.slug = \'hourly-babysitting\'\n'
    || E'    ), NEW.extra_child_price_per_hour) THEN\n'
    || E'      RAISE EXCEPTION \'BOOKING_PROVIDER_INELIGIBLE: Extra child price no longer meets pricing rules.\'\n'
    || E'        USING ERRCODE = \'23514\';\n'
    || E'    END IF;\n'
    || E'    IF NEW.child_count > 1 THEN\n'
    || E'      v_expected_subtotal := v_expected_subtotal + ROUND(\n'
    || E'        NEW.extra_child_price_per_hour * (NEW.child_count - 1)\n'
    || E'          * (EXTRACT(EPOCH FROM (NEW.end_at - NEW.start_at)) / 3600.0),\n'
    || E'        2\n'
    || E'      );\n'
    || E'    END IF;\n'
    || E'  ELSE\n'
    || E'    NEW.child_count := 1;\n'
    || E'    NEW.extra_child_price_per_hour := 0;\n'
    || E'    NEW.babysitting_details := NULL;\n'
    || E'  END IF;\n'
    || E'\n  IF NOT v_rpc_insert\n';
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: pricing anchor not found exactly once';
  END IF;
  EXECUTE replace(v_def, v_anchor, v_new);
END
$do$;

-- ---------------------------------------------------------------------------
-- A child's age is worked out on the Cairo date of the booking start (a 00:30
-- Cairo start is still the previous day in UTC).
DO $do$
DECLARE
  v_def text;
  v_old constant text := '(p_start_at AT TIME ZONE ''utc'')::date';
  v_new constant text := '(p_start_at AT TIME ZONE ''Africa/Cairo'')::date';
BEGIN
  v_def := pg_get_functiondef(
    'public.assert_babysitting_booking_eligible(uuid,uuid,uuid,uuid,timestamp with time zone)'::regprocedure
  );
  IF position(v_new IN v_def) > 0 AND position(v_old IN v_def) = 0 THEN
    RETURN; -- already applied
  END IF;
  IF (length(v_def) - length(replace(v_def, v_old, ''))) / length(v_old) <> 3 THEN
    RAISE EXCEPTION 'babysitting details: expected 3 UTC dates in assert_babysitting_booking_eligible';
  END IF;
  EXECUTE replace(v_def, v_old, v_new);
END
$do$;

-- ---------------------------------------------------------------------------
-- Rescheduling checks every child of the booking, not just the first.
CREATE OR REPLACE FUNCTION public.tg_assert_babysitting_booking_start_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_child uuid;
BEGIN
  IF NEW.start_at IS NOT DISTINCT FROM OLD.start_at THEN
    RETURN NEW;
  END IF;
  PERFORM public.assert_babysitting_booking_eligible(
    NEW.provider_id,
    NEW.service_id,
    NEW.customer_id,
    NEW.family_member_id,
    NEW.start_at
  );
  FOR v_child IN
    SELECT bc.family_member_id
      FROM public.booking_children bc
     WHERE bc.booking_id = NEW.id
       AND bc.family_member_id IS NOT NULL
       AND bc.family_member_id IS DISTINCT FROM NEW.family_member_id
  LOOP
    PERFORM public.assert_babysitting_booking_eligible(
      NEW.provider_id, NEW.service_id, NEW.customer_id, v_child, NEW.start_at
    );
  END LOOP;
  RETURN NEW;
END;
$function$;

-- ---------------------------------------------------------------------------
-- The sitter's own settings.
CREATE OR REPLACE FUNCTION public.provider_set_babysitting_terms(
  p_extra_child_price numeric,
  p_special_needs_experience boolean
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_uid uuid := auth.uid();
  v_provider_id uuid;
  v_cap numeric;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required.' USING ERRCODE = '42501';
  END IF;
  SELECT id INTO v_provider_id FROM public.providers WHERE profile_id = v_uid;
  IF v_provider_id IS NULL THEN
    RAISE EXCEPTION 'Provider authorization required.' USING ERRCODE = '42501';
  END IF;
  -- Never above the hourly babysitting service's maximum price.
  SELECT LEAST(COALESCE(s.maximum_price, 2000), 2000) INTO v_cap
    FROM public.services s WHERE s.slug = 'hourly-babysitting';
  v_cap := COALESCE(v_cap, 2000);
  IF p_extra_child_price IS NULL OR p_extra_child_price < 0 OR p_extra_child_price > v_cap THEN
    RAISE EXCEPTION 'BABYSITTING_EXTRA_CHILD_PRICE_INVALID: Extra child price must be between 0 and %.', v_cap
      USING ERRCODE = '23514';
  END IF;
  PERFORM set_config('app.babysitting_terms_update', '1', true);
  UPDATE public.providers
     SET babysitting_extra_child_price = round(p_extra_child_price, 2),
         special_needs_experience = COALESCE(p_special_needs_experience, false)
   WHERE id = v_provider_id;
  PERFORM set_config('app.babysitting_terms_update', '', true);
  RETURN jsonb_build_object(
    'extra_child_price', round(p_extra_child_price, 2),
    'special_needs_experience', COALESCE(p_special_needs_experience, false)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.provider_set_babysitting_terms(numeric, boolean) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.provider_set_babysitting_terms(numeric, boolean) TO authenticated;

-- The two terms columns change only through provider_set_babysitting_terms.
-- App users (authenticated / anon, sitters and admins alike) cannot set them
-- with a direct table write; a client insert gets the defaults.
CREATE OR REPLACE FUNCTION public.tg_guard_provider_babysitting_terms()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO 'public'
AS $function$
BEGIN
  IF current_user NOT IN ('authenticated', 'anon')
     OR current_setting('app.babysitting_terms_update', true) = '1' THEN
    RETURN NEW;
  END IF;
  IF TG_OP = 'INSERT' THEN
    NEW.babysitting_extra_child_price := 0;
    NEW.special_needs_experience := false;
    RETURN NEW;
  END IF;
  IF NEW.babysitting_extra_child_price IS DISTINCT FROM OLD.babysitting_extra_child_price
     OR NEW.special_needs_experience IS DISTINCT FROM OLD.special_needs_experience THEN
    RAISE EXCEPTION 'Babysitting terms can only be changed through provider_set_babysitting_terms.'
      USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_guard_provider_babysitting_terms ON public.providers;
CREATE TRIGGER trg_guard_provider_babysitting_terms
  BEFORE INSERT OR UPDATE ON public.providers
  FOR EACH ROW EXECUTE FUNCTION public.tg_guard_provider_babysitting_terms();

-- Sitters who offer babysitting but have no age groups yet take every group
-- (PO decision). From now on, no groups means no children.
INSERT INTO public.provider_age_group_capabilities (provider_id, age_group_code)
SELECT DISTINCT ps.provider_id, g.code
  FROM public.provider_services ps
  JOIN public.services s ON s.id = ps.service_id
  JOIN public.categories c ON c.id = s.category_id
  CROSS JOIN public.child_age_groups g
 WHERE c.slug = 'babysitting'
   AND g.is_active
   AND NOT EXISTS (
     SELECT 1 FROM public.provider_age_group_capabilities ag
      WHERE ag.provider_id = ps.provider_id
   )
ON CONFLICT DO NOTHING;

-- The onboarding snapshot shows them back to the sitter.
DO $do$
DECLARE
  v_def text;
  v_anchor constant text := '''max_children_per_booking'', v_provider.max_children_per_booking';
BEGIN
  v_def := pg_get_functiondef('public.provider_onboarding_snapshot()'::regprocedure);
  IF position('babysitting_extra_child_price' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: snapshot anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    v_anchor
      || ', ''babysitting_extra_child_price'', v_provider.babysitting_extra_child_price'
      || ', ''special_needs_experience'', v_provider.special_needs_experience'
      || ', ''babysitting_extra_child_price_max'', (SELECT LEAST(COALESCE(s_cap.maximum_price, 2000), 2000)'
      || ' FROM public.services s_cap WHERE s_cap.slug = ''hourly-babysitting'')'
  );
END
$do$;

-- ---------------------------------------------------------------------------
-- What a customer needs to choose children before booking: the sitter's
-- limit, extra price, age groups and the special-needs badge. Approved
-- providers only; nothing private.
CREATE OR REPLACE FUNCTION public.babysitting_provider_terms(p_provider_ids uuid[])
RETURNS TABLE (
  provider_id uuid,
  max_children integer,
  extra_child_price numeric,
  special_needs_experience boolean,
  age_groups text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
  SELECT
    p.id,
    p.max_children_per_booking,
    p.babysitting_extra_child_price,
    p.special_needs_experience,
    COALESCE((
      SELECT array_agg(ag.age_group_code ORDER BY g.sort_order)
        FROM public.provider_age_group_capabilities ag
        JOIN public.child_age_groups g ON g.code = ag.age_group_code
       WHERE ag.provider_id = p.id
    ), '{}'::text[])
  FROM public.providers p
  WHERE p.id = ANY (p_provider_ids[1:200])
    AND p.onboarding_status = 'APPROVED';
$function$;

REVOKE ALL ON FUNCTION public.babysitting_provider_terms(uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.babysitting_provider_terms(uuid[]) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- Account deletion clears the children's names and health notes in
-- booking_children too, like booking_family_member_snapshots.
DO $do$
DECLARE
  v_def text;
  v_anchor constant text := E'  WHERE bfms.booking_id = b.id\n    AND b.customer_id = p_user_id;\n';
BEGIN
  v_def := pg_get_functiondef('public.anonymize_account(uuid,boolean)'::regprocedure);
  IF position('booking_children' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'babysitting details: anonymize anchor not found exactly once';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    v_anchor
      || E'\n'
      || E'  UPDATE public.booking_children bc\n'
      || E'  SET\n'
      || E'    full_name = v_deleted_label,\n'
      || E'    date_of_birth = NULL,\n'
      || E'    gender = NULL,\n'
      || E'    allergies = NULL,\n'
      || E'    medical_notes = NULL,\n'
      || E'    special_needs_note = NULL,\n'
      || E'    emergency_contact_name = NULL,\n'
      || E'    emergency_contact_phone = NULL\n'
      || E'  FROM public.bookings b\n'
      || E'  WHERE bc.booking_id = b.id\n'
      || E'    AND b.customer_id = p_user_id;\n'
  );
END
$do$;
