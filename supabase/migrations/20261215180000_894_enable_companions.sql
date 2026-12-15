-- #894: companions go live. Idempotent; only flips the existing setting.
UPDATE public.settings
SET value = 'true'::jsonb
WHERE key = 'elder_care_allow_companions';
