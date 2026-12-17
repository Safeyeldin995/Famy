// Recovery from src/lib/booking/create-booking-result.ts; web client factory omitted.
export type CreateBookingRpcPayload = {
  booking_id: string;
  created: boolean;
  idempotent_replay: boolean;
};

export type CompletedCreateBookingResult = Record<string, unknown> & {
  id: string;
  price_total?: number | null;
} & {
  created: boolean;
  idempotent_replay: boolean;
  fetch_degraded?: boolean;
};

type FetchBooking = (bookingId: string) => Promise<{
  data: (Record<string, unknown> & { id: string; price_total?: number | null }) | null;
  error: unknown | null;
}>;

export async function completeCreateBookingResult(
  payload: CreateBookingRpcPayload,
  fetchBooking: FetchBooking,
  options: { retryDelayMs?: number } = {},
): Promise<CompletedCreateBookingResult> {
  const retryDelayMs = options.retryDelayMs ?? 250;

  for (let attempt = 0; attempt < 2; attempt += 1) {
    const { data, error } = await fetchBooking(payload.booking_id);
    if (!error && data) {
      return {
        ...data,
        created: payload.created,
        idempotent_replay: payload.idempotent_replay,
      };
    }
    if (attempt === 0) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
    }
  }

  const devLog =
    typeof __DEV__ !== "undefined" ? __DEV__ : process.env.NODE_ENV !== "production";
  if (devLog) {
    console.error("[create_booking] post-create fetch failed", { bookingId: payload.booking_id });
  }

  return {
    id: payload.booking_id,
    created: payload.created,
    idempotent_replay: payload.idempotent_replay,
    fetch_degraded: true,
  } as CompletedCreateBookingResult;
}

// Post-create payment planning is shared with the web (src/lib/booking/post-create-payment.ts).
export {
  isPaymentEligibleBookingStatus,
  planPostCreatePayment,
} from "@shared/booking/post-create-payment";
export type {
  PaymentMethodType,
  PendingPaymentSelection,
  PostCreatePaymentPlan,
} from "@shared/booking/post-create-payment";
