import { describe, expect, it, vi } from "vitest";
import { createPaymobCheckoutForPayment, type SupabaseAdminClient } from "../paymobCheckout.server";
import {
  createPaymobIntention,
  PaymobIntentionIndeterminateError,
  PaymobIntentionRejectedError,
} from "../paymobApi.server";

type PaymentRecord = {
  id: string;
  booking_id: string;
  customer_id: string;
  amount: number;
  currency: string;
  status: string;
  payment_method_code: string;
  payment_method_type: string;
  provider_ref: string | null;
  metadata: Record<string, unknown>;
};

function createMockSupabase(initialPayment: PaymentRecord) {
  const payment = { ...initialPayment, metadata: { ...initialPayment.metadata } };
  const state = { failNextStore: false };
  let chain = Promise.resolve();

  const withLock = async <T>(fn: () => Promise<T> | T): Promise<T> => {
    const run = chain.then(fn);
    chain = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  };

  return {
    payment,
    state,
    async rpc(fn: string, args: Record<string, unknown>) {
      return withLock(async () => {
        if (fn === "customer_apply_wallet_at_checkout") {
          return {
            data: {
              payment_id: payment.id,
              wallet_spent: 0,
              card_amount: payment.amount,
              paid_via_wallet_only: false,
            },
            error: null,
          };
        }
        if (fn === "paymob_reserve_checkout") {
          const checkoutUrl = payment.metadata.paymob_checkout_url;
          const intentionId = payment.metadata.paymob_intention_id ?? payment.provider_ref;
          if (typeof checkoutUrl === "string" && typeof intentionId === "string") {
            return {
              data: { reused: true, checkout_url: checkoutUrl, payment_id: payment.id },
              error: null,
            };
          }
          if (payment.metadata.paymob_checkout_reservation) {
            return {
              data: null,
              error: { message: "Paymob checkout is already in progress for this payment" },
            };
          }
          const channel =
            args.p_channel === "apple_pay" || args.p_channel === "google_pay"
              ? args.p_channel
              : "card";
          payment.metadata = {
            ...payment.metadata,
            paymob_checkout_reservation: crypto.randomUUID(),
            paymob_checkout_reserved_at: new Date().toISOString(),
            channel,
            paymob_checkout_channel: channel,
          };
          return { data: { reused: false, payment_id: payment.id, channel }, error: null };
        }
        if (fn === "paymob_store_checkout_intention") {
          if (state.failNextStore) {
            state.failNextStore = false;
            return { data: null, error: { message: "simulated storage failure" } };
          }
          payment.provider_ref = String(args.p_intention_id);
          payment.metadata = {
            ...payment.metadata,
            paymob_intention_id: args.p_intention_id,
            paymob_checkout_url: args.p_checkout_url,
            trusted_order_id: args.p_order_id,
            trusted_integration_id: args.p_integration_id,
            paymob_checkout_started_at: new Date().toISOString(),
            ...((args.p_extra_metadata as Record<string, unknown> | undefined) ?? {}),
          };
          delete payment.metadata.paymob_checkout_reservation;
          return { data: null, error: null };
        }
        if (fn === "paymob_release_checkout_reservation") {
          delete payment.metadata.paymob_checkout_reservation;
          delete payment.metadata.paymob_checkout_reserved_at;
          return { data: null, error: null };
        }
        return { data: null, error: { message: `unknown rpc ${fn}` } };
      });
    },
    from(table: string) {
      const buildPaymentRow = () => payment;
      const buildBookingRow = () => ({
        id: payment.booking_id,
        customer_id: payment.customer_id,
        status: "confirmed",
        price_total: payment.amount,
        currency: payment.currency,
        service: { name_en: "Test service", name_ar: null },
      });
      const buildProfileRow = () => ({
        full_name: "Test User",
        phone: "+201012345678",
        phone_verified: true,
      });

      const chain = {
        eq: () => chain,
        order: () => ({
          limit: () => ({
            maybeSingle: async () => ({ data: buildPaymentRow(), error: null }),
          }),
        }),
        maybeSingle: async () => ({
          data:
            table === "payments"
              ? buildPaymentRow()
              : table === "profiles"
                ? buildProfileRow()
                : null,
          error: null,
        }),
        single: async () => ({
          data:
            table === "bookings"
              ? buildBookingRow()
              : table === "payments"
                ? buildPaymentRow()
                : buildProfileRow(),
          error: null,
        }),
      };

      return {
        select: () => chain,
      };
    },
  };
}

let releaseIntention: (() => void) | null = null;
let intentionGate = new Promise<void>((resolve) => {
  releaseIntention = resolve;
});

vi.mock("../paymobConfig.server", () => ({
  readPaymobConfig: () => ({
    secretKey: "test-secret",
    publicKey: "test-public",
    hmacSecret: "test-hmac",
    integrationId: 123456,
    baseUrl: "https://accept.paymob.com",
    notificationUrl: "https://example.test/functions/v1/paymob-webhook",
    appOrigin: "http://localhost:8099",
  }),
  readOptionalPaymobIntegrationIdForChannel: () => 123456,
  buildPaymobBookingReturnUrl: (origin: string, bookingId: string) =>
    `${origin}/booking/${bookingId}?paymob_return=1`,
}));

vi.mock("../paymobApi.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../paymobApi.server")>();
  return {
    ...actual,
    createPaymobIntention: vi.fn(async (_config, input) => {
      await intentionGate;
      const intentionId = `intent-${input.specialReference}`;
      return {
        checkoutUrl: `https://accept.paymob.com/unifiedcheckout/?publicKey=test&clientSecret=${intentionId}`,
        intentionId,
        clientSecret: intentionId,
        orderId: 987654,
      };
    }),
  };
});

describe("createPaymobCheckoutForPayment concurrency", () => {
  it("rejects a second checkout while the first intention is still being created, then reuses the stored checkout", async () => {
    intentionGate = new Promise<void>((resolve) => {
      releaseIntention = resolve;
    });

    const mock = createMockSupabase({
      id: "pay-1",
      booking_id: "book-1",
      customer_id: "user-1",
      amount: 250,
      currency: "EGP",
      status: "pending",
      payment_method_code: "paymob",
      payment_method_type: "online",
      provider_ref: null,
      metadata: {},
    });

    const firstPromise = createPaymobCheckoutForPayment({
      supabaseAdmin: mock as unknown as SupabaseAdminClient,
      userId: "user-1",
      bookingId: "book-1",
      paymentId: "pay-1",
    });

    await Promise.resolve();
    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: mock as unknown as SupabaseAdminClient,
        userId: "user-1",
        bookingId: "book-1",
        paymentId: "pay-1",
      }),
    ).rejects.toThrow("already in progress");

    releaseIntention?.();
    const first = await firstPromise;

    const reused = await createPaymobCheckoutForPayment({
      supabaseAdmin: mock as unknown as SupabaseAdminClient,
      userId: "user-1",
      bookingId: "book-1",
      paymentId: "pay-1",
    });

    expect(reused.checkoutUrl).toBe(first.checkoutUrl);
    expect(mock.payment.metadata.paymob_intention_id).toBe("intent-pay-1");
    expect(mock.payment.metadata.trusted_order_id).toBe(987654);
    expect(mock.payment.metadata.trusted_integration_id).toBe(123456);
  });

  it("records the wallet channel on reserve before the intention is stored", async () => {
    intentionGate = Promise.resolve();

    const mock = createMockSupabase({
      id: "pay-w",
      booking_id: "book-w",
      customer_id: "user-1",
      amount: 100,
      currency: "EGP",
      status: "pending",
      payment_method_code: "paymob",
      payment_method_type: "online",
      provider_ref: null,
      metadata: {},
    });

    await createPaymobCheckoutForPayment({
      supabaseAdmin: mock as unknown as SupabaseAdminClient,
      userId: "user-1",
      bookingId: "book-w",
      paymentId: "pay-w",
      channel: "apple_pay",
    });

    expect(mock.payment.metadata.channel).toBe("apple_pay");
    expect(mock.payment.metadata.paymob_checkout_channel).toBe("apple_pay");
  });

  it("releases the reservation when Paymob explicitly rejects the intention request, allowing an immediate retry", async () => {
    intentionGate = Promise.resolve();

    const mock = createMockSupabase({
      id: "pay-2",
      booking_id: "book-2",
      customer_id: "user-1",
      amount: 100,
      currency: "EGP",
      status: "pending",
      payment_method_code: "paymob",
      payment_method_type: "online",
      provider_ref: null,
      metadata: {},
    });

    vi.mocked(createPaymobIntention).mockRejectedValueOnce(
      new PaymobIntentionRejectedError("Could not start Paymob checkout."),
    );

    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: mock as unknown as SupabaseAdminClient,
        userId: "user-1",
        bookingId: "book-2",
        paymentId: "pay-2",
      }),
    ).rejects.toThrow("Could not start Paymob checkout.");

    expect(mock.payment.metadata.paymob_checkout_reservation).toBeUndefined();

    const retried = await createPaymobCheckoutForPayment({
      supabaseAdmin: mock as unknown as SupabaseAdminClient,
      userId: "user-1",
      bookingId: "book-2",
      paymentId: "pay-2",
    });

    expect(retried.checkoutUrl).toContain("intent-pay-2");
  });

  it("keeps the reservation when the Paymob request outcome is indeterminate, blocking an immediate retry", async () => {
    intentionGate = Promise.resolve();

    const mock = createMockSupabase({
      id: "pay-3",
      booking_id: "book-3",
      customer_id: "user-1",
      amount: 100,
      currency: "EGP",
      status: "pending",
      payment_method_code: "paymob",
      payment_method_type: "online",
      provider_ref: null,
      metadata: {},
    });

    vi.mocked(createPaymobIntention).mockRejectedValueOnce(
      new PaymobIntentionIndeterminateError("Could not reach Paymob to start checkout."),
    );

    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: mock as unknown as SupabaseAdminClient,
        userId: "user-1",
        bookingId: "book-3",
        paymentId: "pay-3",
      }),
    ).rejects.toThrow("Could not reach Paymob to start checkout.");

    expect(mock.payment.metadata.paymob_checkout_reservation).toBeDefined();

    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: mock as unknown as SupabaseAdminClient,
        userId: "user-1",
        bookingId: "book-3",
        paymentId: "pay-3",
      }),
    ).rejects.toThrow("already in progress");
  });

  it("keeps the reservation when Paymob succeeds but local storage fails, blocking an immediate retry", async () => {
    intentionGate = Promise.resolve();

    const mock = createMockSupabase({
      id: "pay-4",
      booking_id: "book-4",
      customer_id: "user-1",
      amount: 100,
      currency: "EGP",
      status: "pending",
      payment_method_code: "paymob",
      payment_method_type: "online",
      provider_ref: null,
      metadata: {},
    });

    mock.state.failNextStore = true;

    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: mock as unknown as SupabaseAdminClient,
        userId: "user-1",
        bookingId: "book-4",
        paymentId: "pay-4",
      }),
    ).rejects.toThrow("Could not save Paymob checkout details.");

    expect(mock.payment.metadata.paymob_checkout_reservation).toBeDefined();

    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: mock as unknown as SupabaseAdminClient,
        userId: "user-1",
        bookingId: "book-4",
        paymentId: "pay-4",
      }),
    ).rejects.toThrow("already in progress");
  });
});

describe("createPaymobCheckoutForPayment booking lookup", () => {
  const adminWithBookingError = (error: { message: string; code?: string }) =>
    ({
      from: () => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          maybeSingle: async () => ({ data: null, error: null }),
          single: async () => ({ data: null, error }),
        };
        return chain;
      },
      rpc: async () => ({ data: null, error: null }),
    }) as unknown as SupabaseAdminClient;

  it("reports a missing booking (no rows) as not found", async () => {
    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: adminWithBookingError({ message: "no rows", code: "PGRST116" }),
        userId: "u1",
        bookingId: "b1",
      } as never),
    ).rejects.toThrow("Booking not found.");
  });

  it("reports a database failure as an outage, not a missing booking", async () => {
    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: adminWithBookingError({ message: "timeout", code: "57014" }),
        userId: "u1",
        bookingId: "b1",
      } as never),
    ).rejects.toThrow("Could not load checkout data.");
  });
});

describe("createPaymobCheckoutForPayment verified phone", () => {
  it("rejects checkout when the customer phone is not verified", async () => {
    const mock = createMockSupabase({
      id: "pay-1",
      booking_id: "book-1",
      customer_id: "user-1",
      amount: 250,
      currency: "EGP",
      status: "pending",
      payment_method_code: "paymob",
      payment_method_type: "online",
      provider_ref: null,
      metadata: {},
    });
    const admin = {
      ...mock,
      from(table: string) {
        if (table === "profiles") {
          return {
            select: () => ({
              eq: () => ({
                maybeSingle: async () => ({
                  data: { full_name: "Test User", phone: "+201012345678", phone_verified: false },
                  error: null,
                }),
              }),
            }),
          };
        }
        return mock.from(table);
      },
    } as unknown as SupabaseAdminClient;

    await expect(
      createPaymobCheckoutForPayment({
        supabaseAdmin: admin,
        userId: "user-1",
        bookingId: "book-1",
      }),
    ).rejects.toThrow("Verify your mobile number before paying.");
  });
});

describe("createPaymobCheckoutForPayment pay after the teacher accepts", () => {
  const adminWithBooking = (status: string, serviceMode: string) => {
    const rpcCalls: string[] = [];
    const admin = {
      from: (table: string) => {
        const chain = {
          select: () => chain,
          eq: () => chain,
          order: () => chain,
          limit: () => chain,
          // No verified phone: an allowed booking stops at the next check.
          maybeSingle: async () => ({ data: null, error: null }),
          single: async () =>
            table === "bookings"
              ? {
                  data: { id: "b1", customer_id: "u1", status, service_mode: serviceMode, price_total: 200 },
                  error: null,
                }
              : { data: null, error: null },
        };
        return chain;
      },
      rpc: async (fn: string) => {
        rpcCalls.push(fn);
        return { data: null, error: null };
      },
    } as unknown as SupabaseAdminClient;
    return { admin, rpcCalls };
  };
  const run = (admin: SupabaseAdminClient) =>
    createPaymobCheckoutForPayment({ supabaseAdmin: admin, userId: "u1", bookingId: "b1" } as never);

  it("refuses an online lesson the teacher has not accepted, before any payment work", async () => {
    const { admin, rpcCalls } = adminWithBooking("pending", "online");
    await expect(run(admin)).rejects.toThrow("BOOKING_NOT_PAYABLE_YET");
    expect(rpcCalls).toEqual([]);
  });

  it("allows an accepted online lesson and a pending home visit", async () => {
    for (const [status, mode] of [
      ["confirmed", "online"],
      ["pending", "in_person"],
      ["confirmed", "in_person"],
    ]) {
      await expect(run(adminWithBooking(status, mode).admin)).rejects.toThrow("Verify your mobile number before paying.");
    }
  });

  it("refuses a closed booking", async () => {
    await expect(run(adminWithBooking("cancelled", "online").admin)).rejects.toThrow("This booking is closed.");
  });
});
