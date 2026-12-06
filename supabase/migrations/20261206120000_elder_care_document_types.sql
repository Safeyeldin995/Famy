-- Elder care: enum values must commit before use in the next migration (PG safety).

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'provider_care_type') THEN
    CREATE TYPE public.provider_care_type AS ENUM ('nurse', 'companion');
  END IF;
END
$$;

ALTER TYPE public.document_type ADD VALUE IF NOT EXISTS 'nursing_syndicate_card';
ALTER TYPE public.document_type ADD VALUE IF NOT EXISTS 'nursing_qualification';