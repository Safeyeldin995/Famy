import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "./supabase";
import {
  elderVisitReportQueryKeys,
  fetchElderVisitReport,
  submitElderVisitReport,
  type ElderVisitReportDraft,
} from "@shared/elderVisitReports/elderVisitReports";

export function useElderVisitReport(bookingId: string | undefined, enabled = true) {
  return useQuery({
    enabled: Boolean(bookingId) && enabled,
    queryKey: elderVisitReportQueryKeys.report(bookingId ?? ""),
    queryFn: () => fetchElderVisitReport(supabase, bookingId!),
    staleTime: 30_000,
  });
}

export function useSubmitElderVisitReport(bookingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (draft: ElderVisitReportDraft) => submitElderVisitReport(supabase, bookingId, draft),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: elderVisitReportQueryKeys.report(bookingId) });
    },
  });
}