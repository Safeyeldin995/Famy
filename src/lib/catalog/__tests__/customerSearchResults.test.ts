import { describe, expect, it } from "vitest";
import { buildCustomerSearchResults } from "../customerSearchResults";

const row = (id: string, category: string, rating = 4.5) => ({
  id,
  profile: { full_name: id },
  is_top_pro: false,
  is_verified: true,
  hourly_rate: 200,
  bio_en: "",
  ratings: { rating_avg: rating, rating_count: 1 },
  services: [{ status: "approved", service: { category: { slug: category } } }],
});

describe("buildCustomerSearchResults", () => {
  const babysitters = [row("b1", "babysitting")];
  const teachers = [row("t1", "quran")];
  const elders = [row("e1", "elderly-care")];

  it("includes elder care with all, the chip, and dedupes two categories", () => {
    const dual = row("dual", "babysitting");
    const dualTutor = row("dual", "tutoring");
    const all = buildCustomerSearchResults({
      filter: "all",
      term: "",
      babysitters: [dual],
      teachers: [dualTutor],
      elderCare: elders,
    });
    expect(all.map((p) => p.id)).toEqual(["dual", "e1"]);

    const chip = buildCustomerSearchResults({
      filter: "elderly-care",
      term: "",
      babysitters,
      teachers,
      elderCare: elders,
    });
    expect(chip.map((p) => p.id)).toEqual(["e1"]);

    const withService = buildCustomerSearchResults({
      filter: "all",
      term: "",
      babysitters: [],
      teachers: [],
      elderCare: [row("elder-svc", "elderly-care")],
    });
    expect(withService.map((p) => p.id)).toEqual(["elder-svc"]);
  });

  it("limits tutoring to one teaching door when the URL carries door", () => {
    const teachers = [
      row("school", "tutoring"),
      row("lang", "languages"),
      row("q", "quran"),
    ];
    const allTutors = buildCustomerSearchResults({
      filter: "tutoring",
      term: "",
      babysitters: [],
      teachers,
      elderCare: [],
    });
    expect(allTutors.map((p) => p.id).sort()).toEqual(["lang", "q", "school"]);

    const languagesOnly = buildCustomerSearchResults({
      filter: "tutoring",
      term: "",
      babysitters: [],
      teachers,
      elderCare: [],
      teachingDoorSlug: "languages",
    });
    expect(languagesOnly.map((p) => p.id)).toEqual(["lang"]);
  });
});