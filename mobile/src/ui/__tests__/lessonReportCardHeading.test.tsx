// @vitest-environment jsdom
/** The reminder no longer names the student, so the tutor's report card must. */
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ ctx: {} as Record<string, unknown> }));
type HostProps = { children?: ReactNode; accessibilityRole?: string };
const host = (p: HostProps) =>
  createElement(p.accessibilityRole === "header" ? "h2" : "div", {}, p.children);
vi.mock("react-native", () => ({ View: host, Pressable: host, TextInput: () => null }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("expo-router", () => ({ router: {} }));
vi.mock("@react-native-async-storage/async-storage", () => ({ default: {} }));
vi.mock("lucide-react-native", () => {
  const Icon = () => null;
  return {
    BookOpen: Icon,
    ClipboardList: Icon,
    LineChart: Icon,
    Music2: Icon,
    Pencil: Icon,
    Plus: Icon,
    Trash2: Icon,
  };
});
vi.mock("@/lib/lessonReportQueries", () => ({
  useLessonReport: () => ({ data: state.ctx, isLoading: false, isError: false }),
  useQuranCatalog: () => ({}),
  useSubmitLessonReport: () => ({}),
}));
vi.mock("@/lib/textTranslations", () => ({}));
vi.mock("@/ui/translation/TranslatedText", () => ({ TranslatedText: () => null }));
vi.mock("@/ui/Text", () => ({ Text: host }));
vi.mock("@/ui/Button", () => ({ Button: () => null }));
vi.mock("@/ui/Toast", () => ({ useToast: () => ({}) }));
vi.mock("@/ui/Page", () => ({ Choices: () => null, ui: {} }));
vi.mock("@/ui/a11y", () => ({ bodyTextInputProps: {} }));
vi.mock("@/ui/customer/Primitives", () => ({ customerStyle: {} }));
vi.mock("@/ui/provider/BottomSheetSelect", () => ({ BottomSheetSelect: () => null }));
vi.mock("@/ui/theme", () => ({ colors: {}, fonts: {}, radius: {}, space: {} }));

let root: Root;
let el: HTMLElement;
beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
});
afterEach(() => {
  root.unmount();
  el.remove();
});
async function heading(over: Record<string, unknown>) {
  // No report and no form: only the heading is under test.
  state.ctx = {
    eligible: true,
    kind: "academic",
    viewer_role: "provider",
    can_write: false,
    learner_name: "سلمى",
    learner_is_child: true,
    report: null,
    ...over,
  };
  const { LessonReportCard } = await import("../lessons/LessonReportCard");
  flushSync(() =>
    root.render(createElement(LessonReportCard, { bookingId: "b1", bookingStatus: "completed" })),
  );
  return el.querySelector("h2")!.textContent;
}

it("shows the tutor whose report it is", async () => {
  expect(await heading({})).toBe("lessonReport.title · سلمى");
});

it("keeps the plain title for the family and when there is no name", async () => {
  expect(await heading({ viewer_role: "customer" })).toBe("lessonReport.title");
  expect(await heading({ learner_name: null })).toBe("lessonReport.title");
});
