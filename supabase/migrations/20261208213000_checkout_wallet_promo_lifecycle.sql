-- Checkout promo lifecycle (#852)
--
-- Customer visibility:
--   * Active checkout list: featured promos that fit the booking (service scope, mode, subtotal, customer limits).
--   * History «السابقة»: used redemptions plus expired featured codes until 90 days after expires_at.
--
-- Archival (soft-delete):
--   * archived_at is set 180 days after expires_at for promos with no blocking history need.
--   * Rows with redemptions are never hard-deleted; archived promos stay referencable from bookings.
--
-- Rollback notes:
--   * DROP FUNCTION get_checkout_promo_codes, get_checkout_promo_history, archive_expired_promo_codes;
--   * DROP COLUMN promo_codes.archived_at;
--   * Restore prior get_active_featured_promo_codes() from 20261127010000_promo_mode_scope.sql.
--   * Unschedule cron job famy-archive-expired-promo-codes if present.

ALTER TABLE public.promo_codes
  ADD COLUMN IF NOT EXISTS archived_at timestamptz;

CREATE INDEX IF NOT EXISTS idx_promo_codes_archived_at
  ON public.promo_codes (archived_at)
  WHERE archived_at IS NOT NULL;

-- ---------------------------------------------------------------------------
-- validate_promo_code: treat archived codes as not found
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.validate_promo_code(
  p_code text,
  p_service_id uuid,
  p_subtotal numeric,
  p_service_mode text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_promo RECORD;
  v_service RECORD;
  v_discount numeric(10,2);
  v_customer uuid := auth.uid();
  v_used_by_customer int;
  v_mode text := CASE
    WHEN p_service_mode IN ('online', 'in_person') THEN p_service_mode
    ELSE NULL
  END;
BEGIN
  IF v_customer IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'auth_required');
  END IF;
  IF p_code IS NULL OR btrim(p_code) = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  SELECT * INTO v_promo FROM public.promo_codes WHERE code = upper(btrim(p_code));
  IF NOT FOUND OR v_promo.archived_at IS NOT NULL THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_found');
  END IF;

  IF NOT v_promo.is_active THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'inactive');
  END IF;
  IF v_promo.starts_at IS NOT NULL AND now() < v_promo.starts_at THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'not_started');
  END IF;
  IF v_promo.expires_at IS NOT NULL AND now() > v_promo.expires_at THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'expired');
  END IF;
  IF v_promo.total_usage_limit IS NOT NULL AND v_promo.usage_count >= v_promo.total_usage_limit THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'exhausted');
  END IF;

  IF v_mode IS NOT NULL AND v_promo.applicable_mode <> 'all' AND v_promo.applicable_mode <> v_mode THEN
    RETURN jsonb_build_object(
      'ok', false,
      'reason', CASE v_promo.applicable_mode
        WHEN 'online' THEN 'mode_online_only'
        ELSE 'mode_in_person_only'
      END
    );
  END IF;

  IF p_subtotal IS NULL OR p_subtotal < v_promo.minimum_booking_amount THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'min_total');
  END IF;

  IF v_promo.usage_limit_per_customer IS NOT NULL THEN
    SELECT count(*) INTO v_used_by_customer FROM public.promo_code_redemptions
      WHERE promo_code_id = v_promo.id AND customer_id = v_customer;
    IF v_used_by_customer >= v_promo.usage_limit_per_customer THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'customer_limit');
    END IF;
  END IF;

  IF v_promo.first_booking_only AND EXISTS (SELECT 1 FROM public.bookings WHERE customer_id = v_customer) THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'first_booking_only');
  END IF;

  IF v_promo.applicable_scope = 'services' THEN
    IF p_service_id IS NULL OR NOT EXISTS (
      SELECT 1 FROM public.promo_code_services WHERE promo_code_id = v_promo.id AND service_id = p_service_id
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_applicable');
    END IF;
  ELSIF v_promo.applicable_scope = 'categories' THEN
    IF p_service_id IS NULL THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_applicable');
    END IF;
    SELECT * INTO v_service FROM public.services WHERE id = p_service_id;
    IF NOT FOUND OR NOT EXISTS (
      SELECT 1 FROM public.promo_code_categories WHERE promo_code_id = v_promo.id AND category_id = v_service.category_id
    ) THEN
      RETURN jsonb_build_object('ok', false, 'reason', 'not_applicable');
    END IF;
  END IF;

  v_discount := CASE v_promo.discount_type
    WHEN 'fixed' THEN v_promo.discount_value
    ELSE round(p_subtotal * v_promo.discount_value / 100.0, 2)
  END;
  IF v_promo.maximum_discount IS NOT NULL THEN
    v_discount := LEAST(v_discount, v_promo.maximum_discount);
  END IF;
  v_discount := GREATEST(LEAST(v_discount, p_subtotal), 0);

  RETURN jsonb_build_object(
    'ok', true,
    'promo_code_id', v_promo.id,
    'code', v_promo.code,
    'discount_type', v_promo.discount_type,
    'discount_value', v_promo.discount_value,
    'discount_amount', v_discount,
    'description_en', v_promo.description_en,
    'description_ar', v_promo.description_ar,
    'applicable_mode', v_promo.applicable_mode
  );
END;
$$;

-- ---------------------------------------------------------------------------
-- Checkout-available promos for this booking
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_checkout_promo_codes(uuid, text, numeric);

CREATE FUNCTION public.get_checkout_promo_codes(
  p_service_id uuid,
  p_service_mode text,
  p_subtotal numeric
)
RETURNS TABLE (
  id uuid,
  code text,
  description_en text,
  description_ar text,
  discount_type text,
  discount_value numeric,
  minimum_booking_amount numeric,
  expires_at timestamptz,
  applicable_mode text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_customer uuid := auth.uid();
  v_mode text := CASE
    WHEN p_service_mode IN ('online', 'in_person') THEN p_service_mode
    ELSE NULL
  END;
  v_service public.services%ROWTYPE;
BEGIN
  IF v_customer IS NULL THEN
    RETURN;
  END IF;

  IF p_service_id IS NOT NULL THEN
    SELECT * INTO v_service FROM public.services WHERE id = p_service_id;
  END IF;

  RETURN QUERY
  SELECT
    pc.id,
    pc.code,
    pc.description_en,
    pc.description_ar,
    pc.discount_type,
    pc.discount_value,
    pc.minimum_booking_amount,
    pc.expires_at,
    pc.applicable_mode
  FROM public.promo_codes pc
  WHERE pc.is_featured = true
    AND pc.is_active = true
    AND pc.archived_at IS NULL
    AND (pc.starts_at IS NULL OR now() >= pc.starts_at)
    AND (pc.expires_at IS NULL OR now() <= pc.expires_at)
    AND (pc.total_usage_limit IS NULL OR pc.usage_count < pc.total_usage_limit)
    AND (p_subtotal IS NULL OR p_subtotal >= pc.minimum_booking_amount)
    AND (
      v_mode IS NULL
      OR pc.applicable_mode = 'all'
      OR pc.applicable_mode = v_mode
    )
    AND (
      pc.usage_limit_per_customer IS NULL
      OR (
        SELECT count(*)::int
        FROM public.promo_code_redemptions pcr
        WHERE pcr.promo_code_id = pc.id
          AND pcr.customer_id = v_customer
      ) < pc.usage_limit_per_customer
    )
    AND (
      NOT pc.first_booking_only
      OR NOT EXISTS (SELECT 1 FROM public.bookings b WHERE b.customer_id = v_customer)
    )
  AND (
    pc.applicable_scope = 'all'
    OR (
      pc.applicable_scope = 'services'
      AND p_service_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.promo_code_services pcs
        WHERE pcs.promo_code_id = pc.id AND pcs.service_id = p_service_id
      )
    )
    OR (
      pc.applicable_scope = 'categories'
      AND p_service_id IS NOT NULL
      AND v_service.id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM public.promo_code_categories pcc
        WHERE pcc.promo_code_id = pc.id AND pcc.category_id = v_service.category_id
      )
    )
  )
  ORDER BY pc.expires_at NULLS LAST, pc.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_checkout_promo_codes(uuid, text, numeric) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_checkout_promo_codes(uuid, text, numeric) TO authenticated;

-- ---------------------------------------------------------------------------
-- Checkout history: used + recently expired featured codes (90 days)
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_checkout_promo_history();

CREATE FUNCTION public.get_checkout_promo_history()
RETURNS TABLE (
  kind text,
  promo_code_id uuid,
  code text,
  event_at timestamptz,
  discount_amount numeric
)
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT h.kind, h.promo_code_id, h.code, h.event_at, h.discount_amount
  FROM (
    WITH me AS (SELECT auth.uid() AS customer_id)
    SELECT
      'used'::text AS kind,
      pcr.promo_code_id,
      COALESCE(b.promo_code, pc.code) AS code,
      pcr.redeemed_at AS event_at,
      pcr.discount_amount
    FROM public.promo_code_redemptions pcr
    JOIN me ON pcr.customer_id = me.customer_id
    LEFT JOIN public.bookings b ON b.id = pcr.booking_id
    LEFT JOIN public.promo_codes pc ON pc.id = pcr.promo_code_id
    UNION ALL
    SELECT
      'expired'::text,
      pc.id,
      pc.code,
      pc.expires_at,
      NULL::numeric
    FROM public.promo_codes pc
    CROSS JOIN me
    WHERE me.customer_id IS NOT NULL
      AND pc.is_featured = true
      AND pc.archived_at IS NULL
      AND pc.expires_at IS NOT NULL
      AND pc.expires_at < now()
      AND pc.expires_at >= now() - interval '90 days'
      AND NOT EXISTS (
        SELECT 1 FROM public.promo_code_redemptions pcr
        WHERE pcr.promo_code_id = pc.id AND pcr.customer_id = me.customer_id
      )
  ) h
  ORDER BY h.event_at DESC;
$$;

REVOKE ALL ON FUNCTION public.get_checkout_promo_history() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_checkout_promo_history() TO authenticated;

-- ---------------------------------------------------------------------------
-- Featured list (home + profile): hide archived; history retention unchanged
-- ---------------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_active_featured_promo_codes();

CREATE FUNCTION public.get_active_featured_promo_codes()
RETURNS TABLE (
  id uuid,
  code text,
  description_en text,
  description_ar text,
  discount_type text,
  discount_value numeric,
  minimum_booking_amount numeric,
  expires_at timestamptz,
  applicable_mode text
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
#variable_conflict use_column
DECLARE
  v_customer uuid := auth.uid();
BEGIN
  IF v_customer IS NULL THEN
    RETURN;
  END IF;

  RETURN QUERY
  SELECT
    pc.id,
    pc.code,
    pc.description_en,
    pc.description_ar,
    pc.discount_type,
    pc.discount_value,
    pc.minimum_booking_amount,
    pc.expires_at,
    pc.applicable_mode
  FROM public.promo_codes pc
  WHERE pc.is_featured = true
    AND pc.is_active = true
    AND pc.archived_at IS NULL
    AND (pc.starts_at IS NULL OR now() >= pc.starts_at)
    AND (pc.expires_at IS NULL OR now() <= pc.expires_at)
    AND (pc.total_usage_limit IS NULL OR pc.usage_count < pc.total_usage_limit)
    AND (
      pc.usage_limit_per_customer IS NULL
      OR (
        SELECT count(*)::int
        FROM public.promo_code_redemptions pcr
        WHERE pcr.promo_code_id = pc.id
          AND pcr.customer_id = v_customer
      ) < pc.usage_limit_per_customer
    )
    AND (
      NOT pc.first_booking_only
      OR NOT EXISTS (
        SELECT 1 FROM public.bookings b WHERE b.customer_id = v_customer
      )
    )
  ORDER BY pc.expires_at NULLS LAST, pc.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_active_featured_promo_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_active_featured_promo_codes() TO authenticated;

-- ---------------------------------------------------------------------------
-- Scheduled archival: 180 days after expiry; never hard-delete redeemed rows
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.archive_expired_promo_codes()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_count integer;
BEGIN
  UPDATE public.promo_codes pc
  SET archived_at = now(),
      is_active = false,
      updated_at = now()
  WHERE pc.archived_at IS NULL
    AND pc.expires_at IS NOT NULL
    AND pc.expires_at < now() - interval '180 days';
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

REVOKE ALL ON FUNCTION public.archive_expired_promo_codes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.archive_expired_promo_codes() TO service_role;

DO $cron$
BEGIN
  BEGIN
    EXECUTE 'CREATE EXTENSION IF NOT EXISTS pg_cron';
  EXCEPTION WHEN OTHERS THEN
    RAISE NOTICE 'archive_expired_promo_codes: pg_cron unavailable (%); schedule externally.', SQLERRM;
    RETURN;
  END;

  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid)
    FROM cron.job
    WHERE jobname = 'famy-archive-expired-promo-codes';

    PERFORM cron.schedule(
      'famy-archive-expired-promo-codes',
      '15 3 * * *',
      $job$SELECT public.archive_expired_promo_codes();$job$
    );
  END IF;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_cron scheduling skipped (%); schedule archive_expired_promo_codes() daily externally.', SQLERRM;
END;
$cron$;