-- Rollback for 20261231180000_address_pin_area_guard.sql

DROP TRIGGER IF EXISTS trg_validate_address_pin_area ON public.addresses;
DROP FUNCTION IF EXISTS public.tg_validate_address_pin_area();

NOTIFY pgrst, 'reload schema';