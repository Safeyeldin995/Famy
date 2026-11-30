import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  cancellationPolicyForMode,
  type CancellationPolicySettings,
} from "@/lib/customerWallet/cancellationPolicy";
import { useTranslation } from "react-i18next";
import {
  onlineCancelPolicySummary,
  onlineWebCancelPolicySummary,
  onlineCancellationPolicyForWeb,
} from "@/lib/online/smoothFlowUx";
import { cancellationHoursParams } from "@/lib/i18n/arabicHours";

function useCancellationPolicySetting() {
  return useQuery({
    queryKey: ["settings", "cancellation_policy", "online-web"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("settings")
        .select("value")
        .eq("key", "cancellation_policy")
        .maybeSingle();
      if (error) throw error;
      return (data?.value as CancellationPolicySettings | null) ?? null;
    },
    staleTime: 60_000,
  });
}

/**
 * #620: the online free-cancel hours and late fee from the admin setting, for
 * copy that interpolates them ({{hours}}, {{percent}}). Falls back to the
 * default policy while loading.
 */
export function useOnlineCancellationPolicyValues(): {
  hours: number;
  hoursBefore: string;
  percent: number;
} {
  const q = useCancellationPolicySetting();
  const slice =
    q.data === undefined
      ? onlineCancellationPolicyForWeb()
      : cancellationPolicyForMode(q.data, "online");
  const hours = Number(slice.free_cancel_hours) || 0;
  return {
    ...cancellationHoursParams(hours),
    percent: slice.fee_mode === "percent" ? Number(slice.fee_value) || 0 : 0,
  };
}

export function useOnlineCancellationPolicySummary(): {
  summary: string;
  isLoading: boolean;
} {
  const q = useCancellationPolicySetting();
  const { t } = useTranslation();
  const tt = t as unknown as (key: string, values?: Record<string, unknown>) => string;
  if (q.isLoading || q.data === undefined) {
    return { summary: onlineWebCancelPolicySummary(tt), isLoading: q.isLoading };
  }
  return {
    summary: onlineCancelPolicySummary(cancellationPolicyForMode(q.data, "online"), tt),
    isLoading: false,
  };
}
