import { describe, expect, it } from "vitest";
import {
  changeRequest,
  excludedFromApproval,
  itemsAllowApproval,
  unsentRejections,
  type DecisionItem,
} from "../reviewItems";

const item = (patch: Partial<DecisionItem>): DecisionItem => ({
  kind: "document",
  name: "ID",
  decision: "approved",
  ...patch,
});

describe("provider review items", () => {
  it("opens approval when nothing is pending and one service is accepted", () => {
    const service = item({ kind: "service", name: "Care" });
    expect(itemsAllowApproval([item({}), service])).toBe(true);
    // Anything still waiting for a decision blocks.
    expect(itemsAllowApproval([item({ decision: "pending" }), service])).toBe(false);
    expect(itemsAllowApproval([item({}), service, item({ kind: "teaching", decision: "pending" })])).toBe(false);
    expect(itemsAllowApproval([item({}), item({ kind: "service", decision: "pending" })])).toBe(false);
  });

  it("approves without the rejected services and teaching groups (partial approval)", () => {
    const items = [
      item({}),
      item({ kind: "service", name: "Care" }),
      item({ kind: "service", name: "Tutoring", decision: "rejected", reason: "no subjects" }),
      item({ kind: "teaching", name: "Math", decision: "rejected" }),
    ];
    expect(itemsAllowApproval(items)).toBe(true);
    expect(excludedFromApproval(items).map((excluded) => excluded.name)).toEqual([
      "Tutoring",
      "Math",
    ]);
  });

  it("needs at least one accepted service", () => {
    expect(itemsAllowApproval([item({})])).toBe(false);
    expect(
      itemsAllowApproval([item({}), item({ kind: "service", decision: "rejected" })]),
    ).toBe(false);
  });

  it("leaves certificates out of the rule and out of the excluded list", () => {
    const items = [
      item({}),
      item({ kind: "service" }),
      item({ kind: "certificate", name: "Course", decision: "pending" }),
      item({ kind: "certificate", name: "Diploma", decision: "rejected" }),
    ];
    expect(itemsAllowApproval(items)).toBe(true);
    expect(excludedFromApproval(items)).toEqual([]);
  });

  it("sends every rejected item with its reason and names every affected section", () => {
    expect(
      changeRequest(
        [
          item({}),
          item({ name: "Back", decision: "rejected", reason: "blurry" }),
          item({ kind: "service", name: "Care", decision: "rejected", reason: "price" }),
        ],
        " and more ",
        "; ",
      ),
    ).toEqual({
      section: "identity_documents",
      sections: ["identity_documents", "services_prices"],
      reason: "Back: blurry; Care: price; and more",
    });
  });

  it("maps each kind to its existing review section", () => {
    const section = (kind: DecisionItem["kind"]) =>
      changeRequest([item({ kind, decision: "rejected" })], "", "; ").section;
    expect(section("service")).toBe("services_prices");
    expect(section("teaching")).toBe("teaching_groups");
    expect(section("certificate")).toBe("personal_details");
  });

  it("has nothing to send without a rejected item or a note", () => {
    expect(changeRequest([item({})], "  ", "; ")).toEqual({
      section: null,
      sections: [],
      reason: "",
    });
  });

  it("puts identity first, then services, then subjects, whatever the list order", () => {
    const request = changeRequest(
      [
        item({ kind: "teaching", decision: "rejected" }),
        item({ kind: "service", decision: "rejected" }),
        item({ kind: "teaching", name: "Science", decision: "rejected" }),
        item({ decision: "rejected" }),
      ],
      "",
      "; ",
    );
    expect(request.section).toBe("identity_documents");
    expect(request.sections).toEqual(["identity_documents", "services_prices", "teaching_groups"]);
  });
});

describe("unsent change request (bar and leave guard)", () => {
  const submittedAt = "2026-12-20T10:00:00Z";
  it("counts items rejected since the latest submission", () => {
    const items = [
      item({ decision: "rejected", decidedAt: "2026-12-21T08:00:00Z" }),
      item({ kind: "service", decision: "approved", decidedAt: "2026-12-21T08:00:00Z" }),
    ];
    expect(unsentRejections(items, submittedAt).map((i) => i.kind)).toEqual(["document"]);
  });

  it("ignores an item still rejected from the change request the provider already received", () => {
    // provider_submit_onboarding keeps it rejected; the provider resubmitted without changing it.
    const items = [
      item({ kind: "service", name: "Tutoring", decision: "rejected", decidedAt: "2026-12-15T08:00:00Z" }),
      item({ kind: "service", name: "Care" }),
    ];
    expect(unsentRejections(items, submittedAt)).toEqual([]);
  });

  it("never counts certificates and counts a rejection with an unknown time", () => {
    const items = [
      item({ kind: "certificate", decision: "rejected", decidedAt: "2026-12-21T08:00:00Z" }),
      item({ kind: "teaching", decision: "rejected", decidedAt: null }),
    ];
    expect(unsentRejections(items, submittedAt).map((i) => i.kind)).toEqual(["teaching"]);
  });
});
