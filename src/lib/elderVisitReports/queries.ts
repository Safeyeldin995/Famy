import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { elderVisitReportQueryKeys, fetchElderVisitReport } from "./elderVisitReports";

export function useElderVisitReport(bookingId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: elderVisitReportQueryKeys.report(bookingId ?? ""),
    enabled: !!bookingId && enabled,
    queryFn: () => fetchElderVisitReport(supabase, bookingId!),
  });
}