/** Money: a payment that could not be read is unknown, not missing. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";

const i18n = createInstance();
const create = vi.fn(async () => ({ id: "pay-1" }));
const mutation = { mutateAsync: create, mutate: vi.fn(), isPending: false };
const paymentQ: Record<string, unknown> = {};

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) }));
vi.mock("@/lib/i18n", () => ({ currentLang: () => "en" }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/booking/post-create-payment", () => ({
  clearPendingPayment: vi.fn(),
}));
vi.mock("@/lib/db/payment-queries", async (original) => ({
  ...(await original<object>()),
  useBookingPayment: () => paymentQ,
  useCreatePayment: () => mutation,
  useUploadPaymentProof: () => mutation,
  useCapturePayment: () => mutation,
  useRejectPayment: () => mutation,
}));

vi.mock("@/lib/db/payment-methods-queries", () => ({
  useActivePaymentMethods: () => ({
    data: [{ id: "m-cash", code: "cash", method_type: "cash", name_en: "Cash", name_ar: "x" }],
  }),
}));
vi.mock("@/lib/db/customer-wallet-queries", () => ({
  useCustomerWalletBalances: () => ({ data: undefined }),
}));

const { PaymentBlock } = await import("@/components/famio/PaymentBlock");

const show = () =>
  render(
    <PaymentBlock
      bookingId="b1"
      pendingPaymentSelection={{ paymentMethodId: "m-cash", methodType: "cash" }}
      viewer="customer"
      bookingStatus="confirmed"
      serviceMode="in_person"
      authoritativePriceTotal={500}
    />,
  );

beforeEach(async () => {
  create.mockClear();
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en } },
    interpolation: { escapeValue: false },
  });
});
afterEach(cleanup);

describe("PaymentBlock when the payment could not be read", () => {
  it("shows an error with retry, offers no new payment and starts none", () => {
    Object.assign(paymentQ, { data: undefined, isLoading: false, isError: true, refetch: vi.fn() });
    show();
    expect(create).not.toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Cash" })).toBeNull();
    expect(screen.getByRole("button", { name: /retry|try again/i })).toBeTruthy();
  });

  it("still recovers a deferred payment when the read says there is none", () => {
    Object.assign(paymentQ, { data: null, isLoading: false, isError: false, refetch: vi.fn() });
    show();
    expect(create).toHaveBeenCalledTimes(1);
  });
});
