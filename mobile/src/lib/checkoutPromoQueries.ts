import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import type { FeaturedPromoCode } from "./queries";

export type CheckoutPromoHistoryRow = {
  kind: "used" | "expired";
  promo_code_id: string;
  code: string;
  event_at: string;
  discount_amount: number | null;
};

export function useCheckoutPromoCodes(
  serviceId: string,
  serviceMode: "online" | "in_person",
  subtotal: number,
) {
  return useQuery({
    queryKey: ["checkout-promo-codes", serviceId, serviceMode, subtotal],
    enabled: !!serviceId && subtotal > 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_checkout_promo_codes", {
        p_service_id: serviceId,
        p_service_mode: serviceMode,
        p_subtotal: subtotal,
      });
      if (error) throw error;
      return (data ?? []) as FeaturedPromoCode[];
    },
  });
}

export function useCheckoutPromoHistory(open: boolean) {
  return useQuery({
    queryKey: ["checkout-promo-history"],
    enabled: open,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("get_checkout_promo_history");
      if (error) throw error;
      return (data ?? []) as CheckoutPromoHistoryRow[];
    },
  });
}