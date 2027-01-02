import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import i18n from "@/lib/i18n";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { ProviderHomeStates } from "../ProviderHomeStates";
import { visibilityModel, proNavKeys } from "@/lib/provider/proHomeModel";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.getFixedT("ar"), i18n: { language: "ar", dir: () => "rtl" } }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => false,
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@/lib/db/queries", () => ({ useAvatarUrl: () => ({ data: undefined }) }));
vi.mock("@/components/provider/ProviderRequestCard", () => ({ ProviderRequestCard: () => <div>request-card</div> }));
afterEach(cleanup);

const base = { name: "منى عادل", visibleCount: 0, groups: [], upcoming: [], monthNet: 0, lang: "ar" as const };
const row = (id: string, reasons: string[], ok = false) => ({ service_id: id, is_eligible: ok, failure_reasons: reasons, service_name_ar: `خدمة ${id}`, service_name_en: id });

it("draft: one continue button", () => {
  render(<ProviderHomeStates {...base} state="draft" />);
  expect(screen.getByRole("link", { name: "أكمل الطلب" })).toBeTruthy();
});

it("suspended: contact support only", () => {
  render(<ProviderHomeStates {...base} state="suspended" />);
  expect(screen.getByText("حسابك متوقف مؤقتا")).toBeTruthy();
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("not visible: one sentence per reason, services once, only the first owned reason has a button", () => {
  const m = visibilityModel(
    [
      row("a", ["Provider has no valid availability", "Provider-service relationship is pending admin approval"]),
      row("b", ["Provider has no valid availability", "Required evidence is missing or not approved"]),
      row("c", ["Provider-service relationship is pending admin approval"]),
    ],
    { lang: "ar" },
  );
  render(<ProviderHomeStates {...base} state="approved" groups={m.groups} />);
  expect(screen.getByText("ملفك لم يظهر للعملاء بعد")).toBeTruthy();
  expect(screen.getAllByText("حدد مواعيد عملك لتظهر للعملاء")).toHaveLength(1);
  expect(screen.getAllByText("خدمة a")).toHaveLength(2);
  expect(screen.getAllByRole("link").map((a) => a.textContent)[0]).toBe("حدد مواعيد العمل");
});

it("visible: request card, upcoming rows and real earnings only", () => {
  render(<ProviderHomeStates {...base} state="approved" visibleCount={2} request={{ id: "r", start_at: "2026-12-20T10:00:00Z" }} monthNet={500} />);
  expect(screen.getByText("ملفك ظاهر للعملاء")).toBeTruthy();
  expect(screen.getByText("تظهر للعملاء في خدمتين")).toBeTruthy();
  cleanup();
  render(<ProviderHomeStates {...base} state="approved" visibleCount={3} />);
  expect(screen.getByText("تظهر للعملاء في 3 خدمات")).toBeTruthy();
  cleanup();
  render(<ProviderHomeStates {...base} state="approved" visibleCount={2} request={{ id: "r", start_at: "2026-12-20T10:00:00Z" }} monthNet={500} />);
  expect(screen.getByText("request-card")).toBeTruthy();
  expect(screen.getByText("أرباح هذا الشهر")).toBeTruthy();
});

it("visible without a request shows the empty sentence and no earnings card at zero", () => {
  render(<ProviderHomeStates {...base} state="approved" visibleCount={1} />);
  expect(screen.getByText("لا توجد طلبات جديدة")).toBeTruthy();
  expect(screen.getByText("لا يلزمك شيء الآن")).toBeTruthy();
  expect(screen.queryByText("أرباح هذا الشهر")).toBeNull();
});

it("visible with a pending request does not show nothingNow", () => {
  render(
    <ProviderHomeStates
      {...base}
      state="approved"
      visibleCount={2}
      request={{ id: "r", start_at: "2026-12-20T10:00:00Z" }}
      groups={[]}
    />,
  );
  expect(screen.getByText("request-card")).toBeTruthy();
  expect(screen.queryByText("لا يلزمك شيء الآن")).toBeNull();
});

it("vacation is told apart from review", () => {
  const m = visibilityModel([row("a", ["Provider account is inactive, not approved, deleted, or in vacation mode"])], { lang: "ar", vacation: true });
  expect(m.groups[0].id).toBe("vacation");
  expect(visibilityModel([row("a", ["Provider account is inactive, not approved, deleted, or in vacation mode"])], { lang: "ar" }).groups[0].id).toBe("review");
});

it("nav items per state", () => {
  expect(proNavKeys("DRAFT")).toEqual(["dashboard", "profile"]);
  expect(proNavKeys("UNDER_REVIEW")).toEqual(["dashboard", "profile"]);
  expect(proNavKeys("APPROVED")).toHaveLength(4);
});

it("partial online visibility shows in-person gaps under the green headline", () => {
  const m = visibilityModel(
    [
      {
        service_id: "q",
        service_mode: "online",
        is_eligible: true,
        failure_reasons: [],
        service_name_ar: "قرآن",
        service_name_en: "quran",
      },
      {
        service_id: "q",
        service_mode: "in_person",
        is_eligible: false,
        failure_reasons: ["Active Provider and Service zone coverage is missing"],
        service_name_ar: "قرآن",
        service_name_en: "quran",
      },
    ],
    { lang: "ar", offeringMode: "both", zoneCount: 0 },
  );
  render(
    <ProviderHomeStates
      {...base}
      state="approved"
      visibleCount={m.visibleCount}
      headlineKey={m.headlineKey}
      groups={m.groups}
    />,
  );
  expect(screen.getByText("ملفك ظاهر للعملاء أونلاين")).toBeTruthy();
  expect(screen.getByText("خدمة لم تبدأ في منطقتك بعد")).toBeTruthy();
});

it("partial online visibility uses the online headline", () => {
  const m = visibilityModel(
    [
      {
        service_id: "q",
        service_mode: "online",
        is_eligible: true,
        failure_reasons: [],
        service_name_ar: "قرآن",
        service_name_en: "quran",
      },
      {
        service_id: "q",
        service_mode: "in_person",
        is_eligible: false,
        failure_reasons: ["Active Provider and Service zone coverage is missing"],
        service_name_ar: "قرآن",
        service_name_en: "quran",
      },
    ],
    { lang: "ar", offeringMode: "both" },
  );
  expect(m.headlineKey).toBe("proHome.visibleTitleOnline");
  expect(m.visible).toBe(true);
});

it("every proHome key exists in ar and en", () => {
  const keys = (o: any, p = ""): string[] => [...new Set(Object.entries(o).flatMap(([k, v]) => (typeof v === "object" ? keys(v, p + k + ".") : [p + k.replace(/_(zero|one|two|few|many|other)$/, "")])))];
  expect(keys((en as any).proHome).sort()).toEqual(keys((ar as any).proHome).sort());
});

it("a pending request shows in every approved state, even when not visible", () => {
  render(<ProviderHomeStates {...base} state="approved" request={{ id: "r", start_at: "2026-12-20T10:00:00Z" }} upcoming={[{ id: "u", start_at: "2026-12-21T10:00:00Z" }]} />);
  expect(screen.getByText("request-card")).toBeTruthy();
  expect(screen.getByText("ملفك لم يظهر للعملاء بعد")).toBeTruthy();
  expect(screen.getByText("مواعيدك القادمة")).toBeTruthy();
});

it("a bookings error never shows a false empty request", () => {
  render(<ProviderHomeStates {...base} state="approved" visibleCount={1} bookingsError onRetry={() => {}} />);
  expect(screen.queryByText("لا توجد طلبات جديدة")).toBeNull();
  expect(screen.queryByText("مواعيدك القادمة")).toBeNull();
});

it("rejected has its own wording and support link", () => {
  render(<ProviderHomeStates {...base} state="rejected" />);
  expect(screen.getByText("لم نقبل طلبك")).toBeTruthy();
  expect(screen.queryByText("حسابك متوقف مؤقتا")).toBeNull();
  expect(screen.getAllByRole("link")).toHaveLength(1);
});

it("every provider-owned group has an action; only the first is the pink button", () => {
  const m = visibilityModel([row("a", ["Provider has no valid availability", "Required evidence is missing or not approved"])], { lang: "ar" });
  render(<ProviderHomeStates {...base} state="approved" groups={m.groups} />);
  const links = screen.getAllByRole("link").map((a) => a.textContent);
  expect(links).toContain("حدد مواعيد العمل");
  expect(links).toContain("ارفع المستند");
});
