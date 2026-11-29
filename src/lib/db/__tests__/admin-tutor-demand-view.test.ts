import { describe, expect, it } from "vitest";
import {
  filterTutorDemand,
  sortTutorDemand,
  type TutorDemandItem,
} from "../admin-tutor-demand-queries";

const row = (over: Partial<TutorDemandItem>): TutorDemandItem => ({
  service_id: "s",
  service_name_ar: "قرآن",
  service_name_en: "Quran",
  subject_name_ar: null,
  subject_name_en: null,
  curriculum_name_ar: null,
  curriculum_name_en: null,
  level_label_ar: null,
  level_label_en: null,
  service_mode: "online",
  open_requests: 1,
  customers: 1,
  last_requested_at: "2026-11-01T00:00:00Z",
  category: { id: "quran", slug: "quran", name_ar: "قرآن", name_en: "Quran" },
  ...over,
});

describe("admin «الطلبة بيدوروا على إيه»", () => {
  it("puts the most wanted first", () => {
    const sorted = sortTutorDemand([
      row({ service_id: "a", open_requests: 2 }),
      row({ service_id: "b", open_requests: 5 }),
      row({ service_id: "c", open_requests: 5, customers: 3 }),
    ]);
    expect(sorted.map((r) => r.service_id)).toEqual(["c", "b", "a"]);
  });

  it("filters by section and lesson type", () => {
    const items = [
      row({ service_id: "q", service_mode: "online" }),
      row({
        service_id: "m",
        service_mode: "in_person",
        category: { id: "music", slug: "music", name_ar: "موسيقى", name_en: "Music" },
      }),
    ];
    expect(
      filterTutorDemand(items, { categoryId: "music", mode: "all" }).map((r) => r.service_id),
    ).toEqual(["m"]);
    expect(
      filterTutorDemand(items, { categoryId: "all", mode: "online" }).map((r) => r.service_id),
    ).toEqual(["q"]);
  });
});
