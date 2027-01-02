// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import ar from "@shared/i18n/locales/ar";
import { visibilityModel } from "@shared/provider/proHomeModel";

vi.mock("@/lib/provider/proHomeQueries", () => ({
  useProviderSubmittable: () => ({}),
  useReviewRoundStart: () => ({}),
}));
vi.mock("@/lib/provider/onboardingQueries", () => ({
  useSubmitOnboarding: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));
vi.mock("@/lib/provider/queries", () => ({ useMyProviderServices: () => ({ data: [] }) }));
vi.mock("@/lib/provider/teachingQueries", () => ({ useMyTeachingCapabilities: () => ({ data: [] }) }));
vi.mock("@/lib/provider/proRoutes", () => ({ proWebPathToNative: (p: string) => p }));
vi.mock("@/ui/Button", () => ({
  Button: ({ label }: { label: string }) => createElement("button", null, label),
}));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
}));
vi.mock("lucide-react-native", () => ({ ChevronLeft: () => null, ChevronRight: () => null }));
vi.mock("react-native", () => ({
  Pressable: ({ children }: { children?: ReactNode }) => createElement("button", null, children),
  View: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
}));
vi.mock("../v5", () => ({ v5Card: {} }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, space: { lg: 0, sm: 0, md: 0, xs: 0 } }));
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));

function tAr(key: string): string {
  let cur: unknown = ar;
  for (const part of key.split(".")) cur = (cur as Record<string, unknown>)?.[part];
  return typeof cur === "string" ? cur : key;
}
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: tAr, i18n: { language: "ar" } }),
}));

const { VisibilityBlock } = await import("../ProHome");

let root: Root | null = null;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(() => {
  act(() => root?.unmount());
  container.remove();
});

const row = (
  service_id: string,
  service_mode: "online" | "in_person",
  is_eligible: boolean,
  failure_reasons: string[] = [],
) => ({
  service_id,
  service_mode,
  is_eligible,
  failure_reasons,
  service_name_ar: service_id,
  service_name_en: service_id,
});

it("hides nothingNow when a booking request is waiting", async () => {
  const model = visibilityModel([row("q", "online", true)], { lang: "ar", offeringMode: "online" });
  await act(async () => {
    root!.render(createElement(VisibilityBlock, { model, hasRequest: true }));
  });
  expect(container.textContent).not.toContain("لا يلزمك شيء الآن");
});