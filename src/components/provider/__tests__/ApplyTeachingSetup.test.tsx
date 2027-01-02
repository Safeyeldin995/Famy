import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApplyTeachingSetup } from "../ApplyTeachingSetup";

vi.mock("@/lib/db/teaching-queries", () => ({
  useMyTeachingCapabilities: () => ({ data: [], refetch: vi.fn(), error: null, isLoading: false }),
  useTeachingCurricula: () => ({ data: [], error: null, isLoading: false }),
  useTeachingLevels: () => ({ data: [], error: null, isLoading: false }),
  useTeachingSubjectServices: () => ({ data: [{ subject_id: "s1", service_id: "svc1" }], error: null, isLoading: false }),
  useTeachingSubjects: () => ({
    data: [{ id: "s1", code: "math", name_ar: "رياضيات", name_en: "Math" }],
    error: null,
    isLoading: false,
  }),
  useTeachingServiceLevels: () => ({ data: [], error: null, isLoading: false }),
  useRemoveTeachingCapability: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/db/teaching-group-queries", () => ({
  useSaveTeachingGroup: () => ({ mutateAsync: vi.fn() }),
}));
vi.mock("@/lib/provider/teachingReviewMessages", () => ({
  useTeachingReviewMessages: () => ({ data: [] }),
  teachingReviewMessages: () => ({}),
}));
vi.mock("../GroupedTeachingSetup", () => ({
  GroupedTeachingSetup: (props: { variant?: string }) => (
    <div data-testid="grouped-teaching" data-variant={props.variant ?? "screen"} />
  ),
}));

describe("ApplyTeachingSetup", () => {
  it("uses embedded teaching fields without a second sticky bar", () => {
    render(
      <ApplyTeachingSetup
        providerId="p1"
        services={[
          {
            id: "svc1",
            slug: "school-subject-tutoring",
            name_ar: "دروس",
            name_en: "Tutoring",
            minimum_price: 100,
            maximum_price: 500,
          },
        ]}
      />,
    );
    expect(screen.getByTestId("grouped-teaching").getAttribute("data-variant")).toBe("embedded");
  });
});