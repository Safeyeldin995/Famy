import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import {
  parseOnlinePaymentDeadlineSettings,
  type OnlinePaymentDeadlineSettings,
} from "./onlineLessonPaymentDeadline";

/**
 * The confirm → pay window the server enforces (`booking_expiry_settings()`,
 * read by `expire_unpaid_confirmed_bookings()`). `undefined` while loading or
 * on error, so callers fall back to the defaults.
 */
export function useOnlinePaymentDeadlineSettings(
  enabled = true,
): OnlinePaymentDeadlineSettings | undefined {
  const q = useQuery({
    queryKey: ["rpc", "booking_expiry_settings", "online-payment-deadline"],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("booking_expiry_settings");
      if (error) throw error;
      const row = Array.isArray(data) ? data[0] : data;
      return parseOnlinePaymentDeadlineSettings(row);
    },
    staleTime: 5 * 60_000,
  });
  return q.data;
}
