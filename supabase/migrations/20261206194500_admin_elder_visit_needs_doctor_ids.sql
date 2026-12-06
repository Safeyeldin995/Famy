-- Admin bookings filter «تقارير زيارات رعاية كبار السن تحتاج طبيبا».
-- elder_visit_reports has no authenticated SELECT; list booking IDs via SECURITY DEFINER RPC.

CREATE OR REPLACE FUNCTION public.admin_elder_visit_needs_doctor_booking_ids()
RETURNS TABLE (booking_id uuid)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL OR public.has_role(auth.uid(), 'admin') IS NOT TRUE THEN
    RAISE EXCEPTION 'Admin authorization required.' USING ERRCODE = '42501';
  END IF;
  RETURN QUERY
  SELECT r.booking_id
    FROM public.elder_visit_reports r
   WHERE r.general_condition = 'needs_doctor'
     AND r.created_at > now() - interval '30 days';
END;
$$;

REVOKE ALL ON FUNCTION public.admin_elder_visit_needs_doctor_booking_ids() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_elder_visit_needs_doctor_booking_ids() TO authenticated;