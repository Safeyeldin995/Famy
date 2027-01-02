// @vitest-environment jsdom
import { createElement, type ReactNode, type Ref } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type HostProps = {
  children?: ReactNode;
  ref?: Ref<HTMLElement>;
  testID?: string;
  onPress?: () => void;
};
const host = (tag: string) => (p: HostProps) =>
  createElement(tag, { ref: p.ref, "data-testid": p.testID, onClick: p.onPress }, p.children);

vi.mock("react-native", () => ({
  AccessibilityInfo: { sendAccessibilityEvent: vi.fn() },
  Alert: { alert: () => undefined },
  I18nManager: { isRTL: true },
  StyleSheet: { create: (styles: Record<string, unknown>) => styles },
  View: host("div"),
  Pressable: host("button"),
}));
vi.mock("@react-native-async-storage/async-storage", () => ({
  default: { getItem: vi.fn().mockResolvedValue(null), setItem: vi.fn(), removeItem: vi.fn() },
}));
vi.mock("expo-router", () => ({ router: { back: vi.fn() } }));
vi.mock("react-i18next", async () => {
  const { default: ar } = await import("@shared/i18n/locales/ar");
  return {
    useTranslation: () => ({
      t: (key: string) => {
        const parts = key.split(".");
        let node: unknown = ar;
        for (const part of parts) {
          node = (node as Record<string, unknown>)?.[part];
        }
        return typeof node === "string" ? node : key;
      },
      i18n: { language: "ar" },
    }),
  };
});
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/Button", () => ({ Button: host("button") }));
vi.mock("@/ui/theme", () => ({
  space: { xs: 4, sm: 8, md: 12, lg: 16 },
  colors: {},
  shadow: {},
}));
vi.mock("../provider/BottomSheetSelect", () => ({
  BottomSheetSelect: ({ label }: { label: string }) => createElement("label", {}, label),
}));
vi.mock("../provider/ProviderPriceStepper", () => ({
  ProviderPriceStepper: () => createElement("input", { "aria-label": "session-price" }),
}));
vi.mock("../lessons/LessonIllustration", () => ({ LessonIllustration: () => null }));
vi.mock("../lessons/LessonSubjectChips", () => ({
  LessonSubjectChips: () => createElement("div", { "data-testid": "subject-chips" }),
}));
vi.mock("../provider/TeachingAudiencePicker", () => ({ TeachingAudiencePicker: () => null }));
vi.mock("@/lib/provider/teachingQueries", () => ({
  useMyTeachingCapabilities: () => ({ data: [], isLoading: false, isError: false }),
  useTeachingCurricula: () => ({ data: [{ id: "curriculum", code: "eg", name_ar: "مصر", name_en: "EG" }], isLoading: false, isError: false }),
  useTeachingLevels: () => ({ data: [{ id: "grade", name_ar: "صف", name_en: "Grade" }], isLoading: false, isError: false }),
  useTeachingSubjectServices: () => ({
    data: [{ subject_id: "subject", service_id: "service" }],
    isLoading: false,
    isError: false,
  }),
  useTeachingSubjects: () => ({
    data: [{ id: "subject", code: "math", name_ar: "رياضيات", name_en: "Math" }],
    isLoading: false,
    isError: false,
  }),
  useTeachingServiceLevels: () => ({
    data: [{ service_id: "service", level_id: "grade" }],
    isLoading: false,
    isError: false,
  }),
  useRemoveTeachingCapability: () => ({ mutateAsync: vi.fn() }),
  useSaveTeachingGroup: () => ({ mutateAsync: vi.fn() }),
  useSetTeachingAudience: () => ({ isPending: false, mutate: vi.fn() }),
}));

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
});

async function renderEmbedded() {
  const { TeachingGroupsSetup } = await import("../provider/TeachingGroupsSetup");
  flushSync(() => {
    root.render(
      createElement(TeachingGroupsSetup, {
        providerId: "p1",
        variant: "embedded",
        services: [
          {
            id: "service",
            slug: "school-subject-tutoring",
            name_ar: "دروس",
            name_en: "Tutoring",
            minimum_price: 100,
            maximum_price: 500,
            allowed_session_durations: [60],
          },
        ],
      }),
    );
  });
}

it("uses «أضف مادة» when no subject is saved yet (mobile apply)", async () => {
  await renderEmbedded();
  expect(container.textContent).toContain("أضف مادة");
  expect(container.textContent).not.toContain("أضف مادة أخرى");
});

it("shows one missing-subject hint beside the subject control on mobile", async () => {
  await renderEmbedded();
  const matches = container.textContent?.match(/اختر المادة أولا/g) ?? [];
  expect(matches).toHaveLength(1);
  expect(container.textContent).not.toContain("اختر المادة أولا لتظهر المستويات");
});