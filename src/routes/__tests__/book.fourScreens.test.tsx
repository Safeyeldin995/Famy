import { formatNumber, formatEGP } from "@/lib/format";
import { bookingHoursDurationParams } from "@/lib/i18n/arabicHours";
import type { ReactNode, AnchorHTMLAttributes } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";
import ar from "@/lib/i18n/locales/ar";
import {
  bookingPreviewServices,
  bookingPreviewCapability,
} from "@/test-fixtures/customerBooking";
import { cairoWallTime } from "@/lib/pricing/servicePackages";
import {
  ensureBookingPopstateListener,
  resetBookingPopstateClockForTests,
} from "@/lib/booking/bookingDocumentNavigation";

const state = vi.hoisted(() => ({
  bsTerms: [] as Record<string, unknown>[],
  lang: "en",
  requirementsSuccess: true,
  requirements: [] as {
    id: string;
    name_en: string;
    name_ar: string;
    required_during_booking: boolean;
    fulfillment_mode: string;
    provider_extra_fee: number;
  }[],
  create: vi.fn(),
  payment: vi.fn(),
  navigate: vi.fn(),
  clash: false,
  storage: new Map<string, string>(),
  historyBack: vi.fn(),
  navType: "navigate" as "navigate" | "back_forward",
  paymentExists: true,
  bookingRedirectId: null as string | null,
  providerLoading: false,
  authUserId: "customer-1" as string | null,
  routeSearch: {} as Record<string, unknown>,
}));
const i18n = createInstance();
const query = <T,>(data: T) => ({
  data,
  isSuccess: true,
  isLoading: false,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
});
const member = {
  id: "child-fixture",
  full_name: "Child fixture",
  relationship: "son",
  date_of_birth: "2020-05-12",
  is_active: true,
  education_curriculum_id: "egypt",
  education_level_id: "grade-1",
};
const members = [member];
const services = bookingPreviewServices.map((service) => ({
  service,
  price_override: service.rate,
}));
const capabilities = [
  bookingPreviewCapability,
  { ...bookingPreviewCapability, id: "90", durationMin: 90, price: 600 },
];
const slotCache = new Map<string, { label: string; start: Date; end: Date }[]>();
vi.mock("@/components/famio/FeeDebtBanner", () => ({ FeeDebtBanner: () => null }));
vi.mock("@/lib/auth/useAuth", () => ({
  useAuth: () => ({ user: state.authUserId ? { id: state.authUserId } : null }),
}));
vi.mock("@/lib/db/debt-queries", () => ({
  useMyFeeDebts: () => ({
    data: { open: [], total: 0, inReview: null, lastRejected: null },
    isSuccess: true,
    refetch: async () => ({
      data: { open: [], total: 0, inReview: null, lastRejected: null },
      isError: false,
    }),
  }),
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) }));
vi.mock("@/lib/i18n", () => ({ currentLang: () => state.lang }));
vi.mock("@tanstack/react-router", () => ({
  getRouteApi: () => ({
    useParams: () => ({ providerId: "p1" }),
    useSearch: () => state.routeSearch,
    useRouteContext: () => ({}),
  }),
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => state.navigate,
  useBlocker: () => ({ status: "unblocked" }),
  Link: ({
    to,
    children,
    ...rest
  }: AnchorHTMLAttributes<HTMLAnchorElement> & { to: string; children: ReactNode }) => (
    <a href={to} {...rest}>
      {children}
    </a>
  ),
}));
vi.mock("@/components/famio/ui", () => ({
  PhoneFrame: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  Card: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  EmptyState: ({ title, action }: { title: string; action: ReactNode }) => (
    <div>
      {title}
      {action}
    </div>
  ),
}));
vi.mock("@/components/booking/BookingDetailsSheet", () => ({
  BookingDetailsSheet: ({ onClose }: { onClose: () => void }) => (
    <button onClick={onClose}>Close add details</button>
  ),
}));
vi.mock("@/components/famio/EducationProfileFields", () => ({
  EducationProfileFields: () => <div>School fields</div>,
  educationValueFromIds: (curriculumId: string | null, levelId: string | null) => ({
    educationCurriculumId: curriculumId ?? "",
    educationLevelId: levelId ?? "",
  }),
}));
vi.mock("@/lib/auth/providerOnlyCustomerGuard", () => ({
  useProviderOnlyCustomerRedirect: () => ({ blocking: false }),
}));
vi.mock("@/lib/db/elder-care-queries", () => ({
  useElderCareProviderTypes: () => ({ data: {} }),
}));

vi.mock("@/lib/db/queries", () => ({
  useBabysittingTerms: () => ({ data: state.bsTerms, isSuccess: true }),
  useProvider: () =>
    state.providerLoading
      ? {
          data: undefined,
          isSuccess: false,
          isLoading: true,
          isFetching: true,
          isError: false,
          refetch: vi.fn(),
        }
      : query({
          id: "p1",
          profile: { full_name: "Provider fixture", avatar_url: null },
          hourly_rate: 250,
          ratings: { rating_avg: 4.9, rating_count: 38 },
        }),
  useAvatarUrl: () => query(null),
  useProviderServices: () => query(services),
  useBookableServiceIds: () =>
    query(new Map(services.map((row) => [row.service.id, row.price_override]))),
  useFixedPackageRate: () => query(null),
  useAddresses: () =>
    query([
      {
        id: "address-fixture",
        label: "home",
        street: "Fixture street",
        area: "Fixture area",
        lat: 30,
        lng: 31,
        is_default: true,
      },
    ]),
  useResolveZone: () =>
    query({ name_en: "Fixture area", name_ar: "منطقة الاختبار", travel_fee: 0 }),
  useProviderBookingSettings: () => query({ max_advance_days: 30 }),
  useMyProfile: () => query({ full_name: "Customer fixture" }),
  useAvailableSlots: (
    _providerId: string,
    day: Date | null,
    minutes: number,
    opts: { cairoTime: boolean; fixedStartTime: string | null; includeUnavailable?: boolean },
  ) => {
    const date = day ?? new Date();
    const start = opts.cairoTime
      ? cairoWallTime(date, opts.fixedStartTime ?? "09:00")
      : new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9);
    const key = `${start.toISOString()}:${minutes}:${!!opts.includeUnavailable}`;
    if (!slotCache.has(key))
      slotCache.set(key, [
        {
          label: opts.fixedStartTime ? "6:00 PM" : "9:00 AM",
          start,
          end: new Date(+start + minutes * 60000),
        },
      ]);
    if (opts.includeUnavailable && slotCache.get(key)?.length === 1) {
      slotCache.get(key)?.push({
        label: "Unavailable",
        start: new Date(+start + 3600000),
        end: new Date(+start + (minutes + 60) * 60000),
      });
    }
    return query(slotCache.get(key));
  },
  useBooking: () => query(null),
  useCreateBooking: () => ({ mutateAsync: state.create, isPending: false }),
}));
vi.mock("@/lib/translation/useTextTranslations", () => ({
  translationKey: (id: string, field: string) => `${id}:${field}`,
  useTextTranslations: () => ({ data: new Map<string, string>() }),
}));
vi.mock("@/lib/db/family-members-queries", () => ({
  useActiveFamilyMembers: () => query(members),
}));
vi.mock("@/lib/db/teaching-queries", () => ({
  useApprovedTeachingCapabilities: () => query(capabilities),
}));
vi.mock("@/lib/db/student-education-queries", () => ({
  useCustomerEducationProfile: () => query(null),
  useSaveStudentEducationProfile: () => ({ save: vi.fn() }),
}));
vi.mock("@/lib/db/provider-queries", () => ({
  useRequirementsForService: () => ({
    ...query(state.requirements),
    isSuccess: state.requirementsSuccess,
    isLoading: !state.requirementsSuccess,
  }),
}));
vi.mock("@/lib/db/settings-queries", () => ({
  useBillingSettings: () => query({ platform_fee: 25, vat_percent: 14 }),
  DEFAULT_BILLING_SETTINGS: { platform_fee: 25, vat_percent: 14 },
}));
vi.mock("@/lib/db/payment-methods-queries", () => ({
  useActivePaymentMethods: () =>
    query([
      {
        id: "cash-fixture",
        code: "cash",
        method_type: "cash",
        name_en: "Cash",
        name_ar: "كاش",
        is_default: true,
      },
    ]),
}));
vi.mock("@/lib/db/payment-queries", () => ({
  useCreatePayment: () => ({ mutateAsync: state.payment }),
  mapPaymentInsertError: (e: unknown) =>
    e instanceof Error && e.message.includes("amount")
      ? "bookFlow.paymentAmountMismatch"
      : "bookFlow.paymentRecordFailed",
  bookingHasRecordedPayment: vi.fn(async () => state.paymentExists),
}));
vi.mock("@/lib/db/promo-codes-queries", () => ({
  validatePromoCode: vi.fn(),
  useFeaturedPromoCodes: () => query([]),
}));
vi.mock("@/lib/promo/checkoutPromoQueries", () => ({
  useCheckoutPromoCodes: () => query([]),
  useCheckoutPromoHistory: () => query([]),
}));
vi.mock("@/lib/db/customer-wallet-queries", () => ({
  useCustomerWalletBalances: () =>
    query({ ledger_balance: 0, held_amount: 0, available_amount: 0 }),
}));
vi.mock("@/lib/paymob/paymobRedirect", () => ({ redirectToPaymobCheckout: vi.fn() }));
vi.mock("@/lib/push-prompt", () => ({ markCustomerPushPromptPending: vi.fn() }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: {
    rpc: async (name: string) => {
      if (name === "provider_busy_ranges") {
        return {
          data: state.clash
            ? [{ start_at: "2099-01-01T00:00:00.000Z", end_at: "2099-01-01T23:59:59.000Z" }]
            : [],
          error: null,
        };
      }
      if (name === "customer_apply_wallet_at_checkout") {
        return { data: { paid_via_wallet_only: false, card_amount: 100 }, error: null };
      }
      return { data: null, error: null };
    },
    from: () => {
      const builder = {
        select: () => builder,
        eq: () => builder,
        in: () => builder,
        lt: () => builder,
        gt: () => builder,
        limit: async () => ({ data: state.clash ? [{ id: "taken" }] : [], error: null }),
      };
      return builder;
    },
  },
}));

import { BookContent } from "@/pages/book.providerId";
const ctaButton = () => {
  const labels = [
    i18n.t("bookFlow.ctaPickWhen"),
    i18n.t("bookFlow.ctaConfirmVisit"),
    i18n.t("bookFlow.ctaReviewPay"),
    i18n.t("bookFlow.ctaReviewConfirm"),
    i18n.t("customerBooking.next", { total: "" }).split(" · ")[0],
  ];
  const button = labels
    .map((label) => screen.queryByRole("button", { name: new RegExp(`^${label}`) }))
    .find(Boolean);
  if (!button) throw new Error("next CTA not found");
  return button as HTMLButtonElement;
};
const next = () => fireEvent.click(ctaButton());
const title = (key: string) =>
  screen.getByRole("heading", {
    name: i18n.t(`customerBooking.titles.${key}`, { name: "Provider" }),
  });
function pickSupervision() {
  fireEvent.click(
    screen.getByRole("button", {
      name: new RegExp(i18n.t("bookFlow.supervision.cameras.title")),
    }),
  );
}
async function selectTime() {
  await waitFor(() => expect(title("when")).toBeTruthy());
  const buttons = document.querySelectorAll<HTMLButtonElement>(".booking-time");
  fireEvent.click(buttons[0]);
  const label = document.querySelector(".booking-when")?.textContent;
  next();
  return label;
}
// Babysitting asks who is home and about pets before continuing (same as the app).
function answerBabysitting() {
  fireEvent.click(
    screen.getByRole("button", { name: i18n.t("babysittingBooking.home.family_present") }),
  );
  fireEvent.click(screen.getByRole("button", { name: i18n.t("babysittingBooking.pets.none") }));
}
async function toReview(serviceId = "booking-hourly") {
  render(<BookContent providerId="p1" searchServiceId={serviceId} />);
  next();
  const timeLabel = await selectTime();
  fireEvent.click(screen.getByRole("button", { name: /^Child fixture ·/ }));
  answerBabysitting();
  next();
  expect(title("review")).toBeTruthy();
  return timeLabel;
}
beforeEach(async () => {
  resetBookingPopstateClockForTests();
  ensureBookingPopstateListener();
  state.storage.clear();
  state.navType = "navigate";
  state.paymentExists = true;
  state.providerLoading = false;
  state.authUserId = "customer-1";
  const session = {
    getItem: (k: string) => state.storage.get(k) ?? null,
    setItem: (k: string, v: string) => state.storage.set(k, v),
    removeItem: (k: string) => state.storage.delete(k),
  };
  vi.stubGlobal("sessionStorage", session);
  vi.stubGlobal("history", { back: state.historyBack });
  vi.spyOn(performance, "getEntriesByType").mockImplementation(() => [
    { type: state.navType } as PerformanceNavigationTiming,
  ]);
  state.bsTerms = [];
  members.splice(1);
  state.lang = "en";
  state.requirementsSuccess = true;
  state.requirements = [];
  state.clash = false;
  state.create
    .mockReset()
    .mockResolvedValue({ id: "booking-fixture", created: true, price_total: 1165 });
  state.payment.mockReset().mockResolvedValue({ id: "payment-fixture" });
  state.routeSearch = {};
  state.bookingRedirectId = null;
  state.navigate.mockReset().mockImplementation((opts: { to?: string; params?: { id?: string } }) => {
    if (opts?.to === "/booking/$id") state.bookingRedirectId = opts.params?.id ?? null;
  });
  await i18n.init({
    lng: "en",
    resources: { en: { translation: en }, ar: { translation: ar } },
    interpolation: { escapeValue: false },
  });
});
afterEach(() => {
  resetBookingPopstateClockForTests();
  vi.unstubAllGlobals();
  cleanup();
});

describe("four-screen booking journey", () => {
  it("keeps who-is-home selected on a new babysitting booking after UI updates", async () => {
    render(<BookContent providerId="p1" searchServiceId="booking-hourly" />);
    next();
    await waitFor(() => expect(title("when")).toBeTruthy());
    const buttons = document.querySelectorAll<HTMLButtonElement>(".booking-time");
    fireEvent.click(buttons[0]);
    next();
    fireEvent.click(screen.getByRole("button", { name: /^Child fixture ·/ }));
    const family = screen.getByRole("button", {
      name: i18n.t("babysittingBooking.home.family_present"),
    });
    fireEvent.click(family);
    await waitFor(() => expect(family.getAttribute("aria-pressed")).toBe("true"));
    fireEvent.click(screen.getByRole("button", { name: /^Child fixture ·/ }));
    await waitFor(() => expect(family.getAttribute("aria-pressed")).toBe("true"));
    expect(
      screen.queryByRole("button", {
        name: new RegExp(i18n.t("bookFlow.supervision.cameras.title")),
      }),
    ).toBeNull();
  });

  it.each(["en", "ar"])(
    "uses the same time range and full duration copy on review in %s",
    async (lang) => {
      state.lang = lang;
      await i18n.changeLanguage(lang);
      const timeLabel = await toReview();
      expect(timeLabel).toBeTruthy();
      expect(screen.getByText(timeLabel!)).toBeTruthy();
      expect(
        screen.getByText(
          i18n.t("customerBooking.rateLine", {
            rate: formatEGP(250),
            ...bookingHoursDurationParams(4, lang),
          }),
        ),
      ).toBeTruthy();
      const serviceRow = screen
        .getByRole("button", {
          name: `${i18n.t("common.edit")} ${i18n.t("bookFlow.stepName.service")}`,
        })
        .closest(".booking-review-row");
      expect(serviceRow?.textContent).toContain(
        i18n.t("customerBooking.duration", bookingHoursDurationParams(4, lang)),
      );
      expect(screen.getByText(i18n.t("customerBooking.recipient"))).toBeTruthy();
    },
  );

  it.each(["en", "ar"])(
    "keeps review edits and added-details cancellation in the same draft in %s",
    async (lang) => {
      state.lang = lang;
      await i18n.changeLanguage(lang);
      await toReview();
      fireEvent.click(
        screen.getByRole("button", {
          name: `${i18n.t("common.edit")} ${i18n.t("bookFlow.rowAddress")}`,
        }),
      );
      expect(title("whereWho")).toBeTruthy();
      const notes = screen.getByRole("textbox", {
        name: i18n.t("customerBooking.notes", { name: "Provider" }),
      });
      fireEvent.change(notes, { target: { value: "Keep draft" } });
      fireEvent.click(screen.getByRole("button", { name: i18n.t("customerBooking.addMember") }));
      fireEvent.click(screen.getByRole("button", { name: "Close add details" }));
      expect((notes as HTMLTextAreaElement).value).toBe("Keep draft");
      next();
      expect(title("review")).toBeTruthy();
      expect(screen.getByText("Keep draft")).toBeTruthy();
    },
  );
  it.each(["booking-hourly", "booking-day", "booking-night"])(
    "submits the same payload for %s through four screens",
    async (serviceId) => {
      await toReview(serviceId);
      fireEvent.click(screen.getByRole("button", { name: /^Confirm booking ·/ }));
      await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
      const payload = state.create.mock.calls[0][0];
      expect(payload).toEqual({
        provider_id: "p1",
        service_id: serviceId,
        address_id: "address-fixture",
        family_member_id: "child-fixture",
        start_at: expect.any(String),
        end_at: expect.any(String),
        promo_code_id: null,
        notes: null,
        requirement_selections: [],
        teaching_capability_id: null,
        teaching_subject_code: null,
        teaching_curriculum_code: null,
        teaching_level_code: null,
        supervision_mode: "adult_present",
        service_mode: "in_person",
        children: ["child-fixture"],
        babysitting_details: {
          tasks: [],
          home_presence: "family_present",
          pets: ["none"],
          special_needs: [],
        },
        idempotency_key: expect.any(String),
      });
      expect((Date.parse(payload.end_at) - Date.parse(payload.start_at)) / 3600000).toBe(
        serviceId === "booking-hourly" ? 4 : serviceId === "booking-day" ? 8 : 6,
      );
    },
  );
  it("books two children for babysitting and shows the extra-child line", async () => {
    state.bsTerms = [
      {
        provider_id: "p1",
        max_children: 2,
        extra_child_price: 50,
        special_needs_experience: false,
        age_groups: ["infant", "toddler", "preschool", "school_age", "preteen", "teen"],
      },
    ];
    members.push({
      ...member,
      id: "child-two",
      full_name: "Second child",
      date_of_birth: "2019-03-01",
    });
    render(<BookContent providerId="p1" searchServiceId="booking-hourly" />);
    next();
    await selectTime();
    fireEvent.click(screen.getByRole("button", { name: /^Child fixture ·/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Second child ·/ }));
    answerBabysitting();
    next();
    expect(title("review")).toBeTruthy();
    expect(screen.getByText("Child fixture، Second child")).toBeTruthy();
    expect(
      screen.getByText(
        i18n.t("babysittingBooking.extraChildrenLine", {
          price: formatEGP(50),
          ...bookingHoursDurationParams(4, "en"),
        }),
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm booking ·/ }));
    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    expect(state.create.mock.calls[0][0]).toMatchObject({
      family_member_id: "child-fixture",
      children: ["child-fixture", "child-two"],
      babysitting_details: { home_presence: "family_present", pets: ["none"] },
      supervision_mode: "adult_present",
    });
  });
  it("keeps unknown requirements blocked inline, then requires an explicit either choice", async () => {
    state.requirementsSuccess = false;
    const view = render(<BookContent providerId="p1" />);
    next();
    await selectTime();
    fireEvent.click(screen.getByRole("button", { name: /^Child fixture ·/ }));
    answerBabysitting();
    next();
    expect(title("whereWho")).toBeTruthy();
    state.requirementsSuccess = true;
    state.requirements = [
      {
        id: "req",
        name_en: "Fixture requirement",
        name_ar: "متطلب الاختبار",
        required_during_booking: true,
        fulfillment_mode: "either",
        provider_extra_fee: 50,
      },
    ];
    view.rerender(<BookContent providerId="p1" />);
    next();
    expect(title("whereWho")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: i18n.t("bookFlow.reqIWillProvide") }));
    next();
    expect(title("review")).toBeTruthy();
  });
  it("renders tutoring recipient, cascade pickers, and approved duration choices on screen one", async () => {
    render(<BookContent providerId="p1" searchServiceId="booking-tutoring" />);
    expect(
      screen.getByText(i18n.t("customerBooking.tutoringFrom", { price: formatNumber(450) })),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Child fixture ·/ }));
    pickSupervision();
    expect(screen.getByRole("button", { name: i18n.t("teaching.subject") })).toBeTruthy();
    expect(
      screen.getByRole("button", { name: i18n.t("studentEducation.curriculum") }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: i18n.t("studentEducation.grade") })).toBeTruthy();
    // Same subject/curriculum/level with two durations: cascade preselects taxonomy, user picks duration.
    const durationChip90 = i18n.t("customerBooking.durationPriceChip", {
      minutes: formatNumber(90),
      price: formatEGP(600),
    });
    await waitFor(() => expect(screen.getByRole("button", { name: durationChip90 })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: durationChip90 }));
    expect(title("service")).toBeTruthy();
    next();
    await selectTime();
    next();
    expect(title("review")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm booking ·/ }));
    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    expect(state.create.mock.calls[0][0]).toMatchObject({
      teaching_capability_id: "90",
      teaching_subject_code: "math",
      teaching_curriculum_code: "egypt",
      teaching_level_code: "grade-1",
      family_member_id: "child-fixture",
      supervision_mode: "cameras",
    });
  });
  it("disables unavailable time candidates and keeps them out of selection", async () => {
    render(<BookContent providerId="p1" />);
    next();
    await waitFor(() => expect(title("when")).toBeTruthy());
    const blocked = document.querySelector<HTMLButtonElement>(".booking-time:disabled");
    expect(blocked).not.toBeNull();
    if (!blocked) throw new Error("Expected unavailable chip");
    fireEvent.click(blocked);
    next();
    expect(title("when")).toBeTruthy();
    fireEvent.click(document.querySelector<HTMLButtonElement>(".booking-time:not(:disabled)")!);
    next();
    expect(title("whereWho")).toBeTruthy();
  });
  it("shows slot-taken errors inline on When and keeps the other choices", async () => {
    await toReview();
    state.clash = true;
    fireEvent.click(screen.getByRole("button", { name: /^Confirm booking ·/ }));
    await waitFor(() => expect(title("when")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toBe(i18n.t("bookFlow.slotTaken"));
    expect(state.create).not.toHaveBeenCalled();
  });

  it("writes booking choices to session storage while the customer edits", async () => {
    await toReview();
    const key = "famy:bookingDraft:v1:customer-1:p1";
    await waitFor(() => expect(state.storage.get(key)).toBeTruthy());
    const draft = JSON.parse(state.storage.get(key)!);
    expect(draft.notes).toBe("");
    expect(draft.screen).toBe("review");
  });

  it("navigates to the booking after a duplicate payment insert", async () => {
    state.payment.mockRejectedValue(new Error("A payment already exists for this booking."));
    await toReview();
    fireEvent.click(screen.getByRole("button", { name: /^Confirm booking ·/ }));
    await waitFor(() => expect(state.create).toHaveBeenCalledOnce());
    await waitFor(() =>
      expect(state.navigate).toHaveBeenCalledWith(
        expect.objectContaining({ to: "/booking/$id", replace: true }),
      ),
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("survives provider queries switching from loading to loaded", async () => {
    state.providerLoading = true;
    const view = render(<BookContent providerId="p1" />);
    expect(document.querySelector(".animate-spin")).toBeTruthy();
    state.providerLoading = false;
    view.rerender(<BookContent providerId="p1" />);
    await waitFor(() => expect(title("service")).toBeTruthy());
    next();
    await waitFor(() => expect(title("when")).toBeTruthy());
  });

  it("does not redirect to an old booking on a fresh visit to the same provider", async () => {
    state.storage.set(
      "famy:bookingCreated:v1:customer-1:p1",
      JSON.stringify({ bookingId: "old-booking", at: Date.now() }),
    );
    render(<BookContent providerId="p1" />);
    await waitFor(() => expect(state.bookingRedirectId).toBeNull());
    expect(state.storage.has("famy:bookingCreated:v1:customer-1:p1")).toBe(false);
  });

  it("redirects only when the customer returns with the browser back button", async () => {
    state.navType = "back_forward";
    state.storage.set(
      "famy:bookingCreated:v1:customer-1:p1",
      JSON.stringify({ bookingId: "old-booking", at: Date.now() }),
    );
    render(<BookContent providerId="p1" />);
    await waitFor(() => expect(state.bookingRedirectId).toBe("old-booking"));
  });

  it("redirects when the in-app router pops back onto the book page after success", async () => {
    state.storage.set(
      "famy:bookingCreated:v1:customer-1:p1",
      JSON.stringify({ bookingId: "pop-booking", at: Date.now() }),
    );
    window.dispatchEvent(new Event("popstate"));
    render(<BookContent providerId="p1" />);
    await waitFor(() => expect(state.bookingRedirectId).toBe("pop-booking"));
  });

  it("does not clamp to schedule after popstate when a created booking is pending", async () => {
    state.routeSearch = { screen: "whereWho" };
    state.storage.set(
      "famy:bookingCreated:v1:customer-1:p1",
      JSON.stringify({ bookingId: "pop-booking", at: Date.now() }),
    );
    window.dispatchEvent(new Event("popstate"));
    render(<BookContent providerId="p1" />);
    await waitFor(() => expect(state.bookingRedirectId).toBe("pop-booking"));
    const navigatedToWhen = state.navigate.mock.calls.some((call) => {
      const opts = call[0] as {
        to?: string;
        search?: Record<string, unknown> | ((prev: Record<string, unknown>) => Record<string, unknown>);
      };
      if (opts?.to !== "/book/$providerId") return false;
      const search =
        typeof opts.search === "function" ? opts.search({}) : (opts.search ?? {});
      return search.screen === "when";
    });
    expect(navigatedToWhen).toBe(false);
    expect(
      screen.queryByRole("heading", {
        name: i18n.t("customerBooking.titles.when", { name: "Provider" }),
      }),
    ).toBeNull();
  });

  it("hydrates the session draft after auth finishes loading on a reload", async () => {
    const timeLabel = await toReview();
    const key = "famy:bookingDraft:v1:customer-1:p1";
    const saved = JSON.parse(state.storage.get(key)!);
    cleanup();
    state.authUserId = null;
    state.storage.set(key, JSON.stringify(saved));
    const view = render(<BookContent providerId="p1" />);
    state.authUserId = "customer-1";
    view.rerender(<BookContent providerId="p1" />);
    await waitFor(() => expect(title("review")).toBeTruthy());
    expect(screen.getByText(timeLabel!)).toBeTruthy();
  });

  it("keeps saved time on review after reload while provider data is still loading", async () => {
    const timeLabel = await toReview();
    const key = "famy:bookingDraft:v1:customer-1:p1";
    const saved = JSON.parse(state.storage.get(key)!);
    expect(saved.time).toBeTruthy();
    cleanup();
    state.providerLoading = true;
    state.storage.set(key, JSON.stringify(saved));
    const view = render(<BookContent providerId="p1" />);
    const whileLoading = JSON.parse(state.storage.get(key)!);
    expect(whileLoading.time).toBe(saved.time);
    state.providerLoading = false;
    view.rerender(<BookContent providerId="p1" />);
    await waitFor(() => expect(title("review")).toBeTruthy());
    expect(screen.getByText(timeLabel!)).toBeTruthy();
  });

  it("opens the site exit dialog instead of window.confirm", async () => {
    render(<BookContent providerId="p1" />);
    next();
    await selectTime();
    const back = () => fireEvent.click(screen.getByRole("button", { name: i18n.t("common.back") }));
    back();
    back();
    back();
    fireEvent.click(await screen.findByRole("button", { name: i18n.t("bookFlow.exitLeave") }));
    await waitFor(() =>
      expect(state.navigate).toHaveBeenCalledWith(expect.objectContaining({ to: "/home" })),
    );
  });

  it("shows Arabic payment guidance when payment insert fails", async () => {
    state.lang = "ar";
    await i18n.changeLanguage("ar");
    state.payment.mockRejectedValue(new Error("Payment amount must match"));
    await toReview();
    fireEvent.click(screen.getByRole("button", { name: /تأكيد الحجز/ }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(screen.getByRole("alert").textContent).toContain("تم إنشاء حجزك");
  });

  it("calls create only once when confirm is double-clicked", async () => {
    await toReview();
    let resolveCreate: (value: unknown) => void = () => {};
    state.create.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const confirm = screen.getByRole("button", { name: /^Confirm booking ·/ });
    fireEvent.click(confirm);
    await waitFor(() => expect(state.create.mock.calls.length).toBe(1));
    fireEvent.click(confirm);
    expect(state.create.mock.calls.length).toBe(1);
    resolveCreate({ id: "booking-double", created: true, price_total: 100 });
    await waitFor(() => expect(state.navigate).toHaveBeenCalled());
  });
});
