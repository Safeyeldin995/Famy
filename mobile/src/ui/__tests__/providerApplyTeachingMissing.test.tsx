// @vitest-environment jsdom
/** teaching_required «أكمل» / Next opens the apply-teaching section on step 2. */
import { createElement, type ReactNode, type Ref } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ApplyDraft } from "@/lib/provider/applyDraft";

type HostProps = {
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
  testID?: string;
  onPress?: () => void;
  onLayout?: (e: { nativeEvent: { layout: { y: number } } }) => void;
};
const scrollTo = vi.hoisted(() => vi.fn());
const layouts = vi.hoisted(() => new Map<string, (y: number) => void>());
const host = (tag: string) => (p: HostProps) => {
  if (p.testID && p.onLayout) {
    const onLayout = p.onLayout;
    layouts.set(p.testID, (y) => onLayout({ nativeEvent: { layout: { y } } }));
  }
  return createElement(
    tag,
    { ref: p.ref, "data-testid": p.testID, onClick: p.onPress },
    p.children,
  );
};
vi.mock("react-native", () => ({
  AccessibilityInfo: { sendAccessibilityEvent: vi.fn() },
  Alert: { alert: () => undefined },
  I18nManager: { isRTL: true },
  View: host("div"),
  Pressable: host("button"),
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "ar" } }),
}));
vi.mock("lucide-react-native", () => {
  const Icon = () => null;
  return {
    Baby: Icon,
    Check: Icon,
    ChevronLeft: Icon,
    ChevronRight: Icon,
    GraduationCap: Icon,
    HeartHandshake: Icon,
  };
});
vi.mock("react-native-keyboard-controller", () => ({}));
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/Button", () => ({ Button: host("button") }));
vi.mock("@/ui/Page", () => ({ Choices: () => null, Field: () => null }));
vi.mock("@/ui/DateField", () => ({ DateField: () => null }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, selectionControl: {}, space: {} }));
vi.mock("../provider/BottomSheetSelect", () => ({ BottomSheetSelect: () => null }));
vi.mock("../provider/DocumentUploadCard", () => ({ DocumentUploadCard: () => null }));
vi.mock("../provider/ProviderPriceStepper", () => ({ ProviderPriceStepper: () => null }));
vi.mock("../provider/ApplyTeachingSetup", () => ({
  ApplyTeachingSetup: () => createElement("div", { "data-testid": "apply-teaching-editor" }),
  applyTeachingServiceRows: () => [{ id: "lesson-1", category: { slug: "tutoring" } }],
}));
vi.mock("@shared/provider/setupHelpers", () => ({ setupDateOfBirth: () => true }));
vi.mock("@/lib/provider/documentUpload", () => ({}));

const initial: ApplyDraft = {
  name: "Test",
  mode: "online",
  governorate: "cairo",
  zones: [],
  services: ["lesson-1"],
  prices: {},
  front: true,
  back: true,
  agreed: false,
  nursingSyndicate: false,
  nursingQualification: false,
  careType: null,
  birthDate: "1990-01-01",
  hasPhoto: true,
  maxChildren: null,
  ageGroups: [],
  gender: "",
};
const services = [
  {
    id: "lesson-1",
    slug: "quran-memorization",
    name_en: "Quran",
    name_ar: "قرآن",
    category: { slug: "tutoring" },
    minimum_price: 50,
    maximum_price: 500,
    online_allowed: true,
  },
];

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.useFakeTimers();
  scrollTo.mockClear();
  layouts.clear();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  vi.useRealTimers();
});

it("scrolls to apply-teaching when Next is blocked by teaching_required", async () => {
  const { ProviderApplyFlow } = await import("../provider/ProviderApplyFlow");
  flushSync(() => {
    root.render(
      createElement(ProviderApplyFlow, {
        initial,
        initialStep: 2,
        zones: [],
        services,
        initialMissing: ["teaching_required"],
        loadMissing: async () => ["teaching_required"],
        onSave: async () => undefined,
        providerId: "prov-1",
        onCapture: async () => undefined,
        onPhoto: async () => undefined,
        frame: ({ body, footer, scrollRef }) => {
          (scrollRef as { current: unknown }).current = { scrollTo };
          return createElement("div", null, body, footer);
        },
      }),
    );
  });
  flushSync(() => {
    layouts.get("apply-teaching")?.(420);
  });
  flushSync(() => {
    container.querySelector<HTMLElement>('[data-testid="apply-continue"]')!.click();
  });
  await vi.waitFor(() => expect(scrollTo).toHaveBeenCalled());
  expect(container.querySelector('[data-testid="apply-teaching-editor"]')).toBeTruthy();
  expect(scrollTo).toHaveBeenCalledWith({ y: 412, animated: true });
});