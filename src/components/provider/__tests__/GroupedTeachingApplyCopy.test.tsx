import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { GroupedTeachingSetup } from "../GroupedTeachingSetup";

vi.mock("react-i18next", async () => {
  const { default: ar } = await import("@/lib/i18n/locales/ar");
  return {
    useTranslation: () => ({
      t: (key: string, options?: Record<string, unknown>) => {
        const parts = key.split(".");
        if (parts[0] === "providerClarity" && parts[1] === "missingSubjects" && options?.services) {
          return `missing:${options.services as string}`;
        }
        let node: unknown = ar;
        for (const part of parts) {
          node = (node as Record<string, unknown>)?.[part];
        }
        return typeof node === "string" ? node : key;
      },
      i18n: { language: "ar", dir: () => "rtl" },
    }),
  };
});
vi.mock("@/components/famio/BottomSheetSelect", () => ({
  BottomSheetSelect: ({
    label,
  }: {
    label: string;
  }) => <label>{label}</label>,
}));
vi.mock("@/components/famio/PriceStepper", () => ({
  PriceStepper: () => <input aria-label="session-price" readOnly />,
}));
vi.mock("./BottomSheetMultiSelect", () => ({
  BottomSheetMultiSelect: () => null,
}));
vi.mock("../lessons/LessonSubjectChipRow", () => ({
  LessonSubjectChipRow: () => <div data-testid="subject-chips" />,
}));
vi.mock("./TeachingAudienceChips", () => ({
  TeachingAudienceChips: () => null,
  TeachingAudiencePicker: () => null,
}));

const taxonomy = {
  code: "synthetic",
  name_en: "Synthetic",
  name_ar: "اختبار",
  is_active: true,
  sort_order: 0,
};
const baseProps = {
  services: [
    {
      id: "service",
      slug: "school-subject-tutoring",
      name_en: "Tutoring",
      name_ar: "تدريس",
      minimum_price: 100,
      maximum_price: 500,
      allowed_session_durations: [60],
    },
  ],
  subjects: [{ ...taxonomy, id: "subject", code: "math", max_session_duration_min: 120 }],
  curricula: [{ ...taxonomy, id: "curriculum" }],
  levels: [{ ...taxonomy, id: "grade", name_en: "Grade" }],
  links: [{ subject_id: "subject", service_id: "service" }],
  serviceLevels: [{ service_id: "service", level_id: "grade" }],
  rows: [] as never[],
  onSave: vi.fn().mockResolvedValue(undefined),
  onRemove: vi.fn(),
  onBack: vi.fn(),
};

afterEach(cleanup);

it("uses «أضف مادة» when no subject is saved yet", () => {
  const { container } = render(<GroupedTeachingSetup {...baseProps} variant="embedded" />);
  const headings = [...container.querySelectorAll("p.apply-label")].map((el) => el.textContent);
  expect(headings).toContain("أضف مادة");
  expect(screen.queryByText("أضف مادة أخرى")).toBeNull();
});

it("shows the missing-subject hint once next to the subject control, not at save", () => {
  render(<GroupedTeachingSetup {...baseProps} variant="embedded" />);
  expect(screen.getAllByText("اختر المادة أولا")).toHaveLength(1);
  expect(screen.queryByText("اختر المادة أولا لتظهر المستويات")).toBeNull();
});

it("does not repeat the services-wide missing-subjects banner in the apply embed", () => {
  render(<GroupedTeachingSetup {...baseProps} variant="embedded" />);
  expect(screen.queryByText(/^missing:/)).toBeNull();
});