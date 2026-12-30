// @vitest-environment jsdom
/** The app's application wizard: «تغيير» brings the three work type cards into view. */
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
const focused = vi.hoisted(() => vi.fn());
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
  AccessibilityInfo: {
    sendAccessibilityEvent: (el: HTMLElement, event: string) => focused(el.dataset.testid, event),
  },
  Alert: { alert: () => undefined },
  I18nManager: { isRTL: true },
  Platform: { OS: "ios", Version: "17" },
  View: host("div"),
  Pressable: host("button"),
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: async () => null, setItem: async () => undefined, removeItem: async () => undefined },
}));
vi.mock("../provider/ApplyTeachingSetup", () => ({
  ApplyTeachingSetup: () => null,
  applyTeachingServiceRows: (services: { id: string }[], selectedIds: string[]) =>
    services.filter((s) => selectedIds.includes(s.id)),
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
// Not used on the work type step; its own imports are for the web alias only.
vi.mock("@shared/provider/setupHelpers", () => ({ setupDateOfBirth: () => null }));
vi.mock("@/lib/provider/documentUpload", () => ({}));

const initial: ApplyDraft = {
  name: "",
  mode: "online",
  governorate: "",
  zones: [],
  services: ["quran"],
  prices: {},
  front: false,
  back: false,
  agreed: false,
  nursingSyndicate: false,
  nursingQualification: false,
  careType: null,
  birthDate: "",
  hasPhoto: false,
  maxChildren: null,
  ageGroups: [],
  gender: "",
};
const services = [
  {
    id: "quran",
    name_en: "Quran",
    name_ar: "قرآن",
    category: { slug: "quran" },
    online_allowed: true,
  },
];
const TYPES = ["apply-type-babysitting", "apply-type-elder-care", "apply-type-teacher"];

let el: HTMLElement;
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(() => {
  root.unmount();
  el.remove();
  vi.useRealTimers();
});
const byId = (id: string) => el.querySelector<HTMLElement>(`[data-testid="${id}"]`);

it("scrolls to the type cards when the applicant asks to change the type", async () => {
  const { ProviderApplyFlow } = await import("../provider/ProviderApplyFlow");
  const scrollTo = vi.fn();
  flushSync(() =>
    root.render(
      createElement(ProviderApplyFlow, {
        initial,
        initialStep: 2,
        zones: [],
        services,
        loadMissing: async () => [],
        onSave: async () => undefined,
        onCapture: async () => undefined,
        onPhoto: async () => undefined,
        frame: ({ body, scrollRef }) => {
          (scrollRef as { current: unknown }).current = { scrollTo };
          return body;
        },
      }),
    ),
  );
  layouts.get("apply-type")!(160);
  expect(TYPES.filter(byId)).toEqual(["apply-type-teacher"]);
  flushSync(() => byId("apply-type-change")!.click());
  expect(TYPES.filter(byId)).toEqual(TYPES);
  vi.runAllTimers();
  expect(scrollTo).toHaveBeenCalledWith({ y: 152, animated: true });
  // The screen reader follows: the button it was on is gone.
  expect(focused).toHaveBeenCalledWith("apply-type-babysitting", "focus");
});
