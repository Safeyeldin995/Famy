/** The reminder no longer names the student, so the form it opens must. */
import { afterEach, beforeAll, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";

const state = vi.hoisted(() => ({ ctx: {} as Record<string, unknown> }));
vi.mock("@/lib/db/lesson-report-queries", () => ({
  useLessonReport: () => ({ data: state.ctx, isLoading: false, isError: false }),
}));
vi.mock("@tanstack/react-router", () => ({ Link: () => null }));
vi.mock("../LessonReportForm", () => ({ LessonReportForm: () => <form /> }));
vi.mock("../LessonReportView", () => ({ LessonReportView: () => null }));

import { LessonReportSection } from "../LessonReportSection";

const ctx = {
  eligible: true,
  kind: "academic",
  viewer_role: "provider",
  can_write: true,
  learner_name: "سلمى",
  learner_id: "l1",
  learner_is_child: true,
  report: null,
};

beforeAll(async () => {
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});
afterEach(cleanup);

const heading = (over: Record<string, unknown>) => {
  state.ctx = { ...ctx, ...over };
  render(<LessonReportSection bookingId="b1" bookingStatus="completed" />);
  return screen.getByRole("heading", { level: 2 }).textContent;
};

it("shows the tutor whose report it is, before and after it is sent", () => {
  expect(heading({})).toBe("اكتب تقرير الحصة · سلمى");
  cleanup();
  expect(heading({ report: { id: "r1" }, can_write: false })).toBe("تقرير الحصة · سلمى");
});

it("isolates the name alone, so the separator stays between it and the title", () => {
  heading({ learner_name: "Salma" });
  expect(document.querySelector("h2 bdi")!.textContent).toBe("Salma");
});

it("keeps the plain title for the family and when there is no name", () => {
  expect(heading({ viewer_role: "customer" })).toBe("تقرير الحصة");
  cleanup();
  expect(heading({ learner_name: null })).toBe("اكتب تقرير الحصة");
});
