import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import { initReactI18next } from "react-i18next";
import ar from "@/lib/i18n/locales/ar";
import { OnlineLessonProgress } from "../OnlineLessonProgress";

vi.mock("@/lib/i18n", () => ({ currentLang: () => "ar" }));

beforeAll(async () => {
  await createInstance()
    .use(initReactI18next)
    .init({ lng: "ar", resources: { ar: { translation: ar } } });
});

afterEach(cleanup);

describe("OnlineLessonProgress", () => {
  it("does not show step numbers", () => {
    render(<OnlineLessonProgress journeyIndex={0} />);
    expect(screen.queryByText("1")).toBeNull();
    expect(screen.getByText("تم الطلب")).toBeTruthy();
  });

  it("announces the current step to assistive tech", () => {
    render(<OnlineLessonProgress journeyIndex={1} />);
    const current = screen
      .getAllByRole("listitem")
      .find((el) => el.getAttribute("aria-current") === "step");
    expect(current?.textContent).toContain("الدفع");
  });
});