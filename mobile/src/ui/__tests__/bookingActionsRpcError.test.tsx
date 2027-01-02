// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const host =
  (tag: string) =>
  ({ children }: { children?: ReactNode }) =>
    createElement(tag, null, children);

vi.mock("react-native", () => ({
  View: host("div"),
  Pressable: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) =>
    createElement("button", { type: "button", onClick: onPress }, children),
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "ar" } }),
}));
vi.mock("@/lib/session", () => ({
  useSession: () => ({ session: { user: { id: "customer-1" } } }),
}));
vi.mock("@/lib/queries", () => ({
  useBookingPayment: () => ({
    data: { status: "captured", payment_method_type: "online", proof_path: null },
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
}));
vi.mock("@/lib/bookingQueries", () => ({
  useBookingExpirySettings: () => ({ data: { autoCompleteDays: 7 } }),
  useBookingReview: () => ({ data: null, isLoading: false, isError: false }),
  useSubmitReview: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateBookingStatus: () => ({ mutate: vi.fn(), isPending: false }),
  useCancellationReasons: () => ({
    data: [
      {
        id: "reason-1",
        name_en: "Plans changed",
        name_ar: "تغيير الخطط",
        applicable_statuses: ["confirmed"],
        requires_note: false,
      },
    ],
    isLoading: false,
    isError: false,
    isSuccess: true,
  }),
  useBookingCancellationFee: () => ({
    data: 0,
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  }),
  useCancelBooking: () =>
    useMutation({
      mutationFn: async () => {
        throw { message: "ONLINE_LESSON_MODIFICATION_CLOSED: locked" };
      },
    }),
}));
vi.mock("../Button", () => ({
  Button: ({
    label,
    onPress,
    disabled,
  }: {
    label: string;
    onPress?: () => void;
    disabled?: boolean;
  }) => createElement("button", { type: "button", disabled, onClick: onPress }, label),
}));
vi.mock("../Text", () => ({ Text: host("span") }));
vi.mock("../Page", () => ({
  Choices: ({
    onChange,
    options,
  }: {
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
  }) =>
    createElement(
      "button",
      { type: "button", "data-testid": "pick-reason", onClick: () => onChange(options[0]?.value ?? "") },
      "pick-reason",
    ),
  Field: () => null,
  QueryState: () => null,
  ui: { card: {} },
}));
vi.mock("../theme", () => ({ space: { md: 8, sm: 4 } }));
vi.mock("../StarRatingInput", () => ({ StarRatingInput: () => null }));
vi.mock("../BookingProblem", () => ({ BookingProblem: () => null }));
vi.mock("../Toast", () => ({ useToast: () => ({ show: vi.fn() }) }));
vi.mock("../haptics", () => ({ hapticSuccess: vi.fn() }));

let root: ReturnType<typeof createRoot>;
let el: HTMLElement;

beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});

afterEach(() => {
  root.unmount();
  el.remove();
});

describe("BookingActions cancel errors", () => {
  it("shows the shared cancel copy key when cancellation is refused on screen", async () => {
    const { BookingActions } = await import("../BookingActions");
    const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    flushSync(() =>
      root.render(
        createElement(
          QueryClientProvider,
          { client: qc },
          createElement(BookingActions, {
            booking: {
              id: "b1",
              provider_id: "p1",
              customer_id: "customer-1",
              status: "confirmed",
              service_mode: "online",
            },
          }),
        ),
      ),
    );
    const openCancel = [...el.querySelectorAll("button")].find(
      (b) => b.textContent === "bookingDetail.cancel",
    );
    expect(openCancel).toBeTruthy();
    flushSync(() => openCancel!.click());
    flushSync(() => el.querySelector('[data-testid="pick-reason"]')!.click());
    const confirm = [...el.querySelectorAll("button")].find(
      (b) => b.textContent === "bookingDetail.cancelConfirm",
    );
    expect(confirm).toBeTruthy();
    flushSync(() => confirm!.click());
    await vi.waitFor(() => {
      expect(el.textContent).toContain("common.rpcErrors.onlineLessonModificationClosed");
    });
    expect(el.textContent).not.toMatch(/online lesson/i);
  });
});