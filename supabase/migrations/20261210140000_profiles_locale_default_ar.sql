-- Arabic is the app's default language, so a new profile starts in Arabic and
-- push and email go out in Arabic until the app syncs the chosen language.
-- Existing rows are left as they are: the apps now keep profiles.locale in sync.
ALTER TABLE public.profiles ALTER COLUMN locale SET DEFAULT 'ar';

-- Correct Arabic spelling of the 6th of October zone (exact old value only).
UPDATE public.zones
SET name_ar = 'السادس من أكتوبر', updated_at = now()
WHERE name_ar = 'السادس من اكتوبر';
