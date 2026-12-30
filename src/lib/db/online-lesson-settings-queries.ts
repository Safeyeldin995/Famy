import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { ProviderOfferingMode } from "@/lib/online/offeringMode";
import { PROVIDER_PRICE_SERVICE_EMBED } from "@/lib/db/providerPriceServiceSelect";

/**
 * Online lesson settings for a provider on the website (#712): the same RPCs and
 * rows as the app's «الحصص الأونلاين» screen.
 */

export type OnlineSettingsServiceRow = {
  service_id: string;
  status?: string | null;
  price_override?: number | null;
  online_price_override?: number | null;
  pending_online_price_override?: number | null;
  service?: {
    slug?: string | null;
    pricing_model?: string | null;
    duration_min?: number | null;
    fixed_start_time?: string | null;
    name_en?: string | null;
    name_ar?: string | null;
    is_active?: boolean | null;
    online_allowed?: boolean | null;
    minimum_price?: number | null;
    maximum_price?: number | null;
    category?: {
      slug?: string | null;
      online_allowed?: boolean | null;
      is_active?: boolean | null;
    } | null;
  } | null;
};

export type OnlineSettingsCapabilityRow = {
  id: string;
  service_id: string;
  session_price: number;
  online_session_price?: number | null;
  status: string;
  subject?: { name_en?: string | null; name_ar?: string | null } | null;
  level?: { name_en?: string | null; name_ar?: string | null } | null;
};

const SERVICES_KEY = "online-settings-services";
const CAPS_KEY = "online-settings-capabilities";

export function useOnlineSettingsServices(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: [SERVICES_KEY, providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_services")
        .select(
          `service_id, status, price_override, online_price_override, pending_online_price_override, service:services(name_en, name_ar, is_active, online_allowed, minimum_price, maximum_price, ${PROVIDER_PRICE_SERVICE_EMBED}, category:categories(slug, online_allowed, is_active))`,
        )
        .eq("provider_id", providerId!);
      if (error) throw error;
      return (data ?? []) as unknown as OnlineSettingsServiceRow[];
    },
  });
}

export function useOnlineSettingsCapabilities(providerId: string | undefined) {
  return useQuery({
    enabled: !!providerId,
    queryKey: [CAPS_KEY, providerId],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("provider_teaching_capabilities")
        .select(
          "id, service_id, session_price, online_session_price, status, subject:teaching_subjects(name_en, name_ar), level:teaching_levels(name_en, name_ar)",
        )
        .eq("provider_id", providerId!);
      if (error) throw error;
      return (data ?? []) as unknown as OnlineSettingsCapabilityRow[];
    },
  });
}

async function rpc(name: string, args: Record<string, unknown>) {
  const { error } = await supabase.rpc(name as never, args as never);
  if (error) throw error;
}

export function useSaveOfferingMode() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (mode: ProviderOfferingMode) =>
      rpc("provider_update_offering_mode", { p_offering_mode: mode }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["my-provider"] });
    },
  });
}

export function useSaveServiceOnlinePrice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      serviceId,
      price,
      asRequest,
    }: {
      providerId: string;
      serviceId: string;
      price: number;
      /** Approved providers ask Famy to review a new price instead of setting it. */
      asRequest: boolean;
    }) =>
      rpc(
        asRequest ? "provider_request_online_price_change" : "provider_set_online_service_price",
        {
          p_service_id: serviceId,
          p_price: price,
        },
      ),
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: [SERVICES_KEY, vars.providerId] });
    },
  });
}

export function useCancelServiceOnlinePriceChange() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ serviceId }: { providerId: string; serviceId: string }) =>
      rpc("provider_cancel_online_price_change", { p_service_id: serviceId }),
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: [SERVICES_KEY, vars.providerId] });
    },
  });
}

export function useSaveCapabilityOnlinePrice() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      capabilityId,
      price,
    }: {
      providerId: string;
      capabilityId: string;
      /** null keeps the at-home price for online lessons too. */
      price: number | null;
    }) =>
      rpc("provider_update_teaching_online_session_price", {
        p_capability_id: capabilityId,
        p_price: price,
      }),
    onSuccess: (_d, vars) => {
      void qc.invalidateQueries({ queryKey: [CAPS_KEY, vars.providerId] });
      void qc.invalidateQueries({ queryKey: ["my-teaching-capabilities", vars.providerId] });
    },
  });
}
