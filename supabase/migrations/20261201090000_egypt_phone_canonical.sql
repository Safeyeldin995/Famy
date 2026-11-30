-- One canonical Egyptian mobile normalization for the database, matching the
-- client (src/lib/otp/normalizePhone.ts → egyptMobileNationalDigits).
--
-- Phone fields now show a fixed "+20" and send the national digits or +201…,
-- and people still type the number the way they know it: 01…, 1…, +20 then a
-- leading 0, 0020…, 20…, Arabic-Indic or Persian digits, spaces. Every server
-- path that reads a typed phone now accepts all of those and stores the same
-- value it stored before (profiles keep 201xxxxxxxxx, references keep
-- +201xxxxxxxxx, launch leads keep 01xxxxxxxxx). No stored data changes.

-- ---------------------------------------------------------------------------
-- 201xxxxxxxxx for an Egyptian mobile typed in any common shape, else NULL.
CREATE OR REPLACE FUNCTION public.famy_eg_mobile_digits(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_digits text;
BEGIN
  v_digits := translate(COALESCE(p_phone, ''), '٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹', '01234567890123456789');
  v_digits := regexp_replace(v_digits, '[^0-9]', '', 'g');
  IF v_digits LIKE '0020%' THEN
    v_digits := substr(v_digits, 5);
  ELSIF v_digits LIKE '20%'
    AND (length(v_digits) = 12 OR (length(v_digits) = 13 AND substr(v_digits, 3, 1) = '0')) THEN
    v_digits := substr(v_digits, 3);
  END IF;
  v_digits := ltrim(v_digits, '0');
  IF v_digits ~ '^1[0125][0-9]{8}$' THEN
    RETURN '20' || v_digits;
  END IF;
  RETURN NULL;
END;
$function$;

COMMENT ON FUNCTION public.famy_eg_mobile_digits(text) IS
  'Egyptian mobile in any typed shape → 201xxxxxxxxx, else NULL. Pure; mirrors egyptMobileNationalDigits in the app.';

-- ---------------------------------------------------------------------------
-- Profile-phone digits (used by the parent link and phone lookups): Egyptian
-- mobiles in any shape first, then the previous behaviour for anything else.
CREATE OR REPLACE FUNCTION public.famy_profile_phone_digits(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_mobile text := public.famy_eg_mobile_digits(p_phone);
BEGIN
  IF v_mobile IS NOT NULL THEN RETURN v_mobile; END IF;
  IF v_digits = '' THEN RETURN NULL; END IF;
  IF v_digits LIKE '0020%' THEN
    v_digits := substr(v_digits, 3);
  ELSIF v_digits LIKE '01%' THEN
    v_digits := '2' || v_digits;
  END IF;
  RETURN v_digits;
END;
$function$;

-- ---------------------------------------------------------------------------
-- Provider references: +201xxxxxxxxx for Egyptian mobiles in any shape.
CREATE OR REPLACE FUNCTION public.normalize_reference_phone(p_phone text)
RETURNS text
LANGUAGE plpgsql
IMMUTABLE
SET search_path TO 'public'
AS $function$
DECLARE
  v_digits text := regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g');
  v_mobile text := public.famy_eg_mobile_digits(p_phone);
BEGIN
  IF v_mobile IS NOT NULL THEN RETURN '+' || v_mobile; END IF;
  IF v_digits = '' THEN RETURN NULL; END IF;
  IF v_digits ~ '^20' THEN RETURN '+' || v_digits; END IF;
  IF v_digits ~ '^0' THEN RETURN '+20' || substring(v_digits from 2); END IF;
  RETURN '+20' || v_digits;
END;
$function$;

-- ---------------------------------------------------------------------------
-- set_my_contact_phone and submit_app_launch_lead: accept every shape too.
-- Patched in place (live definition + one anchored insert) so nothing else in
-- those functions changes.
DO $do$
DECLARE
  v_def text;
  v_anchor text;
  v_marker constant text := 'famy_eg_mobile_digits';
BEGIN
  -- set_my_contact_phone: stores 201xxxxxxxxx.
  v_def := pg_get_functiondef('public.set_my_contact_phone(text)'::regprocedure);
  IF position(v_marker IN v_def) = 0 THEN
    v_anchor := E'  IF v_digits !~ ''^201[0125][0-9]{8}$'' THEN\n    RAISE EXCEPTION ''INVALID_PHONE''';
    IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
      RAISE EXCEPTION 'egypt phone: anchor not found exactly once in set_my_contact_phone';
    END IF;
    EXECUTE replace(
      v_def,
      v_anchor,
      E'  v_digits := COALESCE(public.famy_eg_mobile_digits(p_phone), v_digits);\n' || v_anchor
    );
  END IF;

  -- submit_app_launch_lead: stores 01xxxxxxxxx.
  v_def := pg_get_functiondef('public.submit_app_launch_lead(text,text,text,text,text)'::regprocedure);
  IF position(v_marker IN v_def) = 0 THEN
    v_anchor := E'  IF v_phone !~ ''^01[0125][0-9]{8}$'' THEN';
    IF (length(v_def) - length(replace(v_def, v_anchor, ''))) / length(v_anchor) <> 1 THEN
      RAISE EXCEPTION 'egypt phone: anchor not found exactly once in submit_app_launch_lead';
    END IF;
    EXECUTE replace(
      v_def,
      v_anchor,
      E'  v_phone := COALESCE(''0'' || substr(public.famy_eg_mobile_digits(p_phone), 3), v_phone);\n' || v_anchor
    );
  END IF;
END
$do$;
