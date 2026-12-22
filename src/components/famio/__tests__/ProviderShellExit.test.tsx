import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import i18n from "@/lib/i18n";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { ProviderDesktopFrame } from "../ProviderShell";
import { preparationPlaceholderKey } from "@/lib/provider/preparationNotes";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.getFixedT("ar"), i18n: { language: "ar", dir: () => "rtl" } }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => "/pro",
  useNavigate: () => vi.fn(),
  Link: ({ children, to }: { children: ReactNode; to: string }) => <a href={to}>{children}</a>,
}));
vi.mock("@tanstack/react-query", () => ({ useQueryClient: () => ({ cancelQueries: vi.fn(), clear: vi.fn() }) }));
vi.mock("@/integrations/supabase/client", () => ({ supabase: { auth: { signOut: vi.fn() } } }));
const providerState = vi.hoisted(() => ({ status: "APPROVED" as string | undefined }));
vi.mock("@/lib/db/provider-queries", () => ({ useMyProvider: () => ({ data: { onboarding_status: providerState.status } }) }));
afterEach(cleanup);

it("every /pro page has a way back to the website and a sign-out", () => {
  render(<ProviderDesktopFrame><p>x</p></ProviderDesktopFrame>);
  expect(screen.getAllByLabelText("العودة إلى موقع فامي").every((a) => a.getAttribute("href") === "/")).toBe(true);
  expect(screen.getAllByRole("button", { name: "تسجيل الخروج" }).length).toBeGreaterThanOrEqual(2);
});

it("customer instructions placeholder follows the service type", () => {
  const get = (o: any, p: string) => p.split(".").reduce((x, k) => x?.[k], o);
  for (const slug of ["elderly-care", "babysitting", "tutoring", undefined]) {
    const key = preparationPlaceholderKey(slug);
    expect(get(ar, key)).toBeTruthy();
    expect(get(en, key)).toBeTruthy();
  }
  expect(get(ar, preparationPlaceholderKey("elderly-care"))).not.toMatch(/رضيع|رياضيات/);
  expect(get(en, preparationPlaceholderKey("elderly-care"))).not.toMatch(/bottle|math/i);
});

it.each([
  ["DRAFT", ["الرئيسية", "حسابي"]],
  ["SUBMITTED", ["الرئيسية", "حسابي"]],
  ["NEEDS_CHANGES", ["الرئيسية", "حسابي"]],
  ["SUSPENDED", ["الرئيسية", "حسابي"]],
  ["APPROVED", ["الرئيسية", "الحجوزات", "الأرباح", "حسابي"]],
])("side nav for %s shows only %j", (status, labels) => {
  providerState.status = status;
  const { container } = render(<ProviderDesktopFrame><p>x</p></ProviderDesktopFrame>);
  const items = [...container.querySelectorAll(".pro-side-list a")].map((a) => a.textContent);
  expect(items).toEqual(labels);
  expect(items).not.toContain("الجدول");
});

it("/pro shows a visible «العودة إلى موقع فامي» link next to sign-out", () => {
  render(<ProviderDesktopFrame><p>x</p></ProviderDesktopFrame>);
  const visible = screen.getAllByText("العودة إلى موقع فامي");
  expect(visible.length).toBeGreaterThanOrEqual(2);
  expect(visible.every((s) => s.closest("a")?.getAttribute("href") === "/")).toBe(true);
});
