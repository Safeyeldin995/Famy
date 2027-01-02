import { customerProviders, type CustomerProvider } from "@/components/famio/customerProviders";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";

type Row = Parameters<typeof customerProviders>[0][number];

export function buildCustomerSearchResults(args: {
  filter: "all" | "babysitting" | "tutoring" | "elderly-care" | "top";
  term: string;
  babysitters: Row[];
  teachers: Row[];
  elderCare: Row[];
  /** When set, the tutoring filter shows only this teaching category door. */
  teachingDoorSlug?: string | null;
}): CustomerProvider[] {
  const list = customerProviders(
    args.filter === "tutoring"
      ? [...args.teachers, ...args.babysitters]
      : args.filter === "elderly-care"
        ? [...args.elderCare]
        : [...args.babysitters, ...args.teachers, ...args.elderCare],
  );
  const term = args.term.trim().toLowerCase();
  return list.filter((p) => {
    if (args.filter === "babysitting" && !p.categorySlugs.includes("babysitting")) return false;
    if (args.filter === "tutoring" && !p.categorySlugs.some((slug) => isTutoringCategorySlug(slug)))
      return false;
    if (args.filter === "tutoring" && args.teachingDoorSlug) {
      if (!p.categorySlugs.includes(args.teachingDoorSlug)) return false;
    }
    if (args.filter === "elderly-care" && !p.categorySlugs.includes("elderly-care")) return false;
    if (args.filter === "top" && p.rating < 4.85) return false;
    if (!term) return true;
    return (
      p.name.toLowerCase().includes(term) ||
      (p.bio ?? "").toLowerCase().includes(term) ||
      p.areas.some((a) => a.toLowerCase().includes(term))
    );
  });
}