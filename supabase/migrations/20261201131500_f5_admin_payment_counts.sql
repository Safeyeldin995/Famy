-- F5 admin money (#785, #788): one count for "payments needing a decision".
--
-- #785: the home card and the sidebar badge counted only payments.status =
-- 'pending_review', while Payments showed refunds owed, Paymob flags and cash to
-- confirm too. Both now read admin_payment_queue_counts().decisions_total, the same
-- number as the Payments banner.
--
-- #788: a transfer receipt can only be confirmed after the lesson is completed
-- (provider_review_manual_payment refuses earlier, which stays as is). Those
-- receipts were listed as «يحتاج مراجعتك» and counted as work with a faded
-- button. admin_payment_situation now calls them 'reviewAfterLesson' (the app's
-- paymentSituation() does the same); they sit in their own tab, receipts_waiting,
-- and are not counted as needing a decision. They can still be rejected there.
--
-- Counts:
--   needs_action      rows in the «تحتاج إجراء» list (payments + unmapped Paymob)
--   decisions_total   needs_action + fee payments waiting (home card, sidebar, banner)
--   receipts_ready    receipts that can be confirmed now (lesson completed)
--   receipts_waiting  receipts waiting for the lesson to finish
-- No data changes. Re-runnable.

-- ---------------------------------------------------------------------------
-- admin_payment_situation: 'review' only once the lesson is completed, otherwise
-- 'reviewAfterLesson'. Patched in place so nothing else in the function changes.
DO $do$
DECLARE
  v_def text;
  v_a constant text := E'     AND NOT v_closed THEN\n    RETURN ''review'';';
  v_b constant text := E'      IF v_proof IS NOT NULL THEN RETURN ''review''; END IF;';
  v_case constant text :=
    'CASE WHEN v_booking = ''completed'' THEN ''review'' ELSE ''reviewAfterLesson'' END';
BEGIN
  v_def := pg_get_functiondef(
    'public.admin_payment_situation(text, text, text, text, text, boolean, jsonb)'::regprocedure
  );
  IF position('reviewAfterLesson' IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_a, ''))) / length(v_a) <> 1
     OR (length(v_def) - length(replace(v_def, v_b, ''))) / length(v_b) <> 1 THEN
    RAISE EXCEPTION 'f5 admin counts: review anchors not found exactly once in admin_payment_situation';
  END IF;
  v_def := replace(v_def, v_a, E'     AND NOT v_closed THEN\n    RETURN ' || v_case || ';');
  v_def := replace(
    v_def,
    v_b,
    '      IF v_proof IS NOT NULL THEN RETURN ' || v_case || '; END IF;'
  );
  EXECUTE v_def;
END;
$do$;

CREATE OR REPLACE FUNCTION public.admin_payment_queue(
  p_tab text,
  p_query text DEFAULT ''::text,
  p_limit integer DEFAULT 50,
  p_offset integer DEFAULT 0
)
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_tab text := lower(btrim(COALESCE(p_tab, '')));
  v_query text := btrim(COALESCE(p_query, ''));
  v_code text;
  v_limit int := GREATEST(1, LEAST(COALESCE(p_limit, 50), 100));
  v_offset int := GREATEST(COALESCE(p_offset, 0), 0);
  v_total bigint;
  v_items jsonb;
  v_unmapped bigint;
  v_unmapped_items jsonb;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;
  IF v_tab NOT IN (
    'refunds_due', 'receipts_ready', 'receipts_waiting', 'cash_to_confirm', 'needs_action', 'paymob'
  ) THEN
    RAISE EXCEPTION 'Invalid payment queue tab' USING ERRCODE = '23514';
  END IF;

  v_code := regexp_replace(upper(replace(v_query, '-', '')), '^#', '');

  WITH payment_rows AS (
    SELECT
      p.*,
      b.status::text AS booking_status,
      cp.full_name AS customer_name,
      b.provider_id,
      pp.id AS provider_profile_id,
      pp.full_name AS provider_name,
      EXISTS (
        SELECT 1
        FROM public.provider_ledger_entries e
        WHERE e.booking_id = p.booking_id
          AND e.kind = 'cash_collected_platform_share'
      ) AS has_cash_ledger
    FROM public.payments p
    JOIN public.bookings b ON b.id = p.booking_id
    JOIN public.profiles cp ON cp.id = b.customer_id
    JOIN public.providers pro ON pro.id = b.provider_id
    JOIN public.profiles pp ON pp.id = pro.profile_id
  ),
  situated AS (
    SELECT r.*,
      public.admin_payment_situation(
        r.status::text,
        r.payment_method_type,
        r.method::text,
        r.proof_path,
        r.booking_status,
        r.has_cash_ledger,
        r.metadata
      ) AS situation
    FROM payment_rows r
  ),
  query_filtered AS (
    SELECT s.*
    FROM situated s
    WHERE v_query = ''
       OR COALESCE(s.customer_name, '') ILIKE '%' || v_query || '%'
       OR COALESCE(s.provider_name, '') ILIKE '%' || v_query || '%'
       OR s.booking_id::text ILIKE '%' || v_query || '%'
       OR (
         v_code <> ''
         AND upper(replace(s.booking_id::text, '-', '')) ILIKE v_code || '%'
       )
  ),
  filtered AS (
    SELECT s.*
    FROM query_filtered s
    WHERE (v_tab = 'refunds_due' AND s.situation = 'refundDue')
       OR (v_tab = 'receipts_ready' AND s.situation = 'review')
       OR (v_tab = 'receipts_waiting' AND s.situation = 'reviewAfterLesson')
       OR (v_tab = 'cash_to_confirm' AND s.situation = 'cashUnconfirmed')
       OR (
         v_tab = 'needs_action'
         AND s.situation IN ('refundDue', 'review', 'cashUnconfirmed', 'paymobNeedsAction')
       )
       OR (v_tab = 'paymob' AND s.situation = 'paymobNeedsAction')
  ),
  page AS (
    SELECT f.*
    FROM filtered f
    ORDER BY f.created_at DESC, f.id DESC
    LIMIT v_limit
    OFFSET v_offset
  )
  SELECT
    (SELECT count(*) FROM filtered),
    COALESCE((
      SELECT jsonb_agg(
        (to_jsonb(pg) - ARRAY[
          'booking_status', 'customer_name', 'provider_id',
          'provider_profile_id', 'provider_name'
        ]) || jsonb_build_object(
          'booking', jsonb_build_object(
            'id', pg.booking_id,
            'status', pg.booking_status,
            'customer', jsonb_build_object(
              'id', pg.customer_id,
              'full_name', pg.customer_name
            ),
            'provider', jsonb_build_object(
              'id', pg.provider_id,
              'profile', jsonb_build_object(
                'id', pg.provider_profile_id,
                'full_name', pg.provider_name
              )
            )
          )
        )
        ORDER BY pg.created_at DESC, pg.id DESC
      )
      FROM page pg
    ), '[]'::jsonb)
  INTO v_total, v_items;

  -- Unmapped Paymob captures have no payment row: they belong to both lists.
  IF v_tab IN ('needs_action', 'paymob') THEN
    SELECT count(*) INTO v_unmapped
    FROM public.paymob_unmapped_captures u
    WHERE u.needs_admin_review AND u.reconciled_payment_id IS NULL;

    SELECT COALESCE(
      jsonb_agg(
        jsonb_build_object(
          'id', NULL,
          'booking_id', NULL,
          'customer_id', NULL,
          'amount', round(u.amount_cents::numeric / 100.0, 2),
          'currency', COALESCE(u.currency, 'EGP'),
          'status', 'captured',
          'method', 'paymob',
          'payment_method_type', 'online',
          'payment_method_code', 'paymob',
          'created_at', u.created_at,
          'metadata', u.metadata || jsonb_build_object(
            'paymob_unmapped', true,
            'paymob_order_id', u.paymob_order_id,
            'paymob_transaction_id', u.paymob_transaction_id,
            'needs_admin_review', true
          ),
          'situation', 'paymobNeedsAction',
          'booking', NULL
        ) ORDER BY u.created_at DESC
      ),
      '[]'::jsonb
    )
    INTO v_unmapped_items
    FROM public.paymob_unmapped_captures u
    WHERE u.needs_admin_review AND u.reconciled_payment_id IS NULL;

    v_total := COALESCE(v_total, 0) + COALESCE(v_unmapped, 0);
    v_items := COALESCE(v_items, '[]'::jsonb) || COALESCE(v_unmapped_items, '[]'::jsonb);
  END IF;

  RETURN jsonb_build_object(
    'tab', v_tab,
    'total', v_total,
    'limit', v_limit,
    'offset', v_offset,
    'items', v_items
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_payment_queue(text, text, integer, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_queue(text, text, integer, integer) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_payment_queue_counts()
RETURNS jsonb
LANGUAGE plpgsql
STABLE SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_refunds bigint;
  v_receipts bigint;
  v_receipts_waiting bigint;
  v_cash bigint;
  v_needs_action bigint;
  v_fee_payments bigint;
  v_unmapped bigint;
  v_paymob bigint;
BEGIN
  IF auth.uid() IS NULL OR NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin required' USING ERRCODE = '42501';
  END IF;

  WITH situated AS (
    SELECT
      public.admin_payment_situation(
        p.status::text,
        p.payment_method_type,
        p.method::text,
        p.proof_path,
        b.status::text,
        EXISTS (
          SELECT 1
          FROM public.provider_ledger_entries e
          WHERE e.booking_id = p.booking_id
            AND e.kind = 'cash_collected_platform_share'
        ),
        p.metadata
      ) AS situation
    FROM public.payments p
    JOIN public.bookings b ON b.id = p.booking_id
  )
  SELECT
    count(*) FILTER (WHERE situation = 'refundDue'),
    count(*) FILTER (WHERE situation = 'review'),
    count(*) FILTER (WHERE situation = 'reviewAfterLesson'),
    count(*) FILTER (WHERE situation = 'cashUnconfirmed'),
    count(*) FILTER (WHERE situation IN ('refundDue', 'review', 'cashUnconfirmed', 'paymobNeedsAction')),
    count(*) FILTER (WHERE situation = 'paymobNeedsAction')
  INTO v_refunds, v_receipts, v_receipts_waiting, v_cash, v_needs_action, v_paymob
  FROM situated;

  SELECT count(*)
  INTO v_fee_payments
  FROM public.customer_debt_settlements s
  WHERE s.status = 'pending_review';

  SELECT count(*)
  INTO v_unmapped
  FROM public.paymob_unmapped_captures u
  WHERE u.needs_admin_review AND u.reconciled_payment_id IS NULL;

  -- needs_action is exactly the «تحتاج إجراء» list (it includes unmapped Paymob
  -- captures); decisions_total adds the fee payments that live in their own tab.
  v_needs_action := COALESCE(v_needs_action, 0) + COALESCE(v_unmapped, 0);

  RETURN jsonb_build_object(
    'refunds_due', COALESCE(v_refunds, 0),
    'receipts_ready', COALESCE(v_receipts, 0),
    'receipts_waiting', COALESCE(v_receipts_waiting, 0),
    'cash_to_confirm', COALESCE(v_cash, 0),
    'needs_action', v_needs_action,
    'fee_payments', COALESCE(v_fee_payments, 0),
    'decisions_total', v_needs_action + COALESCE(v_fee_payments, 0),
    'paymob', COALESCE(v_paymob, 0) + COALESCE(v_unmapped, 0)
  );
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_payment_queue_counts() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_payment_queue_counts() TO authenticated;

-- #785: the home card and the sidebar badge read the same number as Payments.
-- Patched in place on the live definition so nothing else in the function changes.
DO $do$
DECLARE
  v_def text;
  v_anchor constant text :=
    E'  SELECT ''payments_pending_review''::text, count(*) FROM public.payments pay\n    WHERE pay.status = ''pending_review''';
  v_marker constant text := 'decisions_total';
BEGIN
  v_def := pg_get_functiondef('public.admin_work_queue_counts()'::regprocedure);
  IF position(v_marker IN v_def) > 0 THEN
    RETURN;
  END IF;
  IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
    RAISE EXCEPTION 'f5 admin counts: anchor not found exactly once in admin_work_queue_counts';
  END IF;
  EXECUTE replace(
    v_def,
    v_anchor,
    E'  SELECT ''payments_pending_review''::text,\n'
    || E'    COALESCE((public.admin_payment_queue_counts() ->> ''decisions_total'')::bigint, 0)'
  );
END;
$do$;
