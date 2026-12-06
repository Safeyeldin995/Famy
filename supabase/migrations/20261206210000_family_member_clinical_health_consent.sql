-- Clinical health fields on family_members require an explicit consent timestamp.

ALTER TABLE public.family_members
  ADD COLUMN IF NOT EXISTS clinical_health_consent_at timestamptz;

COMMENT ON COLUMN public.family_members.clinical_health_consent_at IS
  'Set when the guardian consents to store allergies, medications, conditions, medical notes, or treating-doctor contact for provider sharing.';

CREATE OR REPLACE FUNCTION public.family_member_has_clinical_health_data(
  p_allergies text,
  p_medical_notes text,
  p_medications text,
  p_elder_conditions jsonb,
  p_doctor_name text,
  p_doctor_phone text
)
RETURNS boolean
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT
    NULLIF(btrim(COALESCE(p_allergies, '')), '') IS NOT NULL
    OR NULLIF(btrim(COALESCE(p_medical_notes, '')), '') IS NOT NULL
    OR NULLIF(btrim(COALESCE(p_medications, '')), '') IS NOT NULL
    OR NULLIF(btrim(COALESCE(p_doctor_name, '')), '') IS NOT NULL
    OR NULLIF(btrim(COALESCE(p_doctor_phone, '')), '') IS NOT NULL
    OR (
      p_elder_conditions IS NOT NULL
      AND jsonb_typeof(p_elder_conditions) = 'array'
      AND jsonb_array_length(p_elder_conditions) > 0
    );
$$;

-- Rows saved before this column existed already had guardian consent in the old UI.
-- Rerun-safe: only backfill when consent is still null.
UPDATE public.family_members fm
SET clinical_health_consent_at = COALESCE(fm.updated_at, fm.created_at, now())
WHERE fm.clinical_health_consent_at IS NULL
  AND public.family_member_has_clinical_health_data(
    fm.allergies,
    fm.medical_notes,
    fm.medications,
    fm.elder_conditions,
    fm.doctor_name,
    fm.doctor_phone
  );

CREATE OR REPLACE FUNCTION public.tg_validate_family_member()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF NEW.relationship = 'other' AND (NEW.relationship_other IS NULL OR length(btrim(NEW.relationship_other)) = 0) THEN
    RAISE EXCEPTION 'A custom relationship label is required when relationship is Other.' USING ERRCODE = '23514';
  END IF;
  IF NEW.relationship <> 'other' THEN
    NEW.relationship_other := NULL;
  END IF;
  IF NEW.date_of_birth > CURRENT_DATE THEN
    RAISE EXCEPTION 'Date of birth cannot be in the future.' USING ERRCODE = '23514';
  END IF;
  IF NEW.emergency_contact_name IS NOT NULL AND length(btrim(NEW.emergency_contact_name)) > 0
     AND (NEW.emergency_contact_phone IS NULL OR length(btrim(NEW.emergency_contact_phone)) = 0)
  THEN
    RAISE EXCEPTION 'Emergency contact phone is required when an emergency contact name is provided.' USING ERRCODE = '23514';
  END IF;
  IF NEW.phone IS NOT NULL AND NEW.phone !~ '^\+\d{8,15}$' THEN
    RAISE EXCEPTION 'Phone number must be in a valid international format.' USING ERRCODE = '23514';
  END IF;
  IF NEW.emergency_contact_phone IS NOT NULL AND NEW.emergency_contact_phone !~ '^\+\d{8,15}$' THEN
    RAISE EXCEPTION 'Emergency contact phone number must be in a valid international format.' USING ERRCODE = '23514';
  END IF;
  IF NEW.doctor_phone IS NOT NULL AND NEW.doctor_phone !~ '^\+\d{8,15}$' THEN
    RAISE EXCEPTION 'Doctor phone number must be in a valid international format.' USING ERRCODE = '23514';
  END IF;
  IF public.family_member_has_clinical_health_data(
    NEW.allergies,
    NEW.medical_notes,
    NEW.medications,
    NEW.elder_conditions,
    NEW.doctor_name,
    NEW.doctor_phone
  ) AND NEW.clinical_health_consent_at IS NULL THEN
    RAISE EXCEPTION 'FAMILY_MEMBER_HEALTH_CONSENT_REQUIRED: Health data requires guardian consent.'
      USING ERRCODE = '23514';
  END IF;
  IF NOT public.family_member_has_clinical_health_data(
    NEW.allergies,
    NEW.medical_notes,
    NEW.medications,
    NEW.elder_conditions,
    NEW.doctor_name,
    NEW.doctor_phone
  ) THEN
    NEW.clinical_health_consent_at := NULL;
  END IF;
  RETURN NEW;
END;
$$;