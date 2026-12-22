import { describe, expect, it } from "vitest";
import { allRequiredAccepted, changeRequest, type DecisionItem } from "../reviewItems";

const item = (patch: Partial<DecisionItem>): DecisionItem => ({
  kind: "document",
  name: "ID",
  decision: "approved",
  ...patch,
});

describe("provider review items", () => {
  it("opens approval only when every required item is accepted", () => {
    expect(allRequiredAccepted([item({}), item({ kind: "service" })])).toBe(true);
    expect(allRequiredAccepted([item({}), item({ decision: "pending" })])).toBe(false);
    expect(allRequiredAccepted([item({ kind: "teaching", decision: "rejected" })])).toBe(false);
    // Certificates are never decided by approve-all, so they do not gate it.
    expect(allRequiredAccepted([item({ kind: "certificate", decision: "pending" })])).toBe(true);
  });

  it("sends every rejected item with its reason under the first item's section", () => {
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
    ).toEqual({ section: "identity_documents", reason: "Back: blurry; Care: price; and more" });
  });

  it("maps each kind to its existing review section", () => {
    const section = (kind: DecisionItem["kind"]) =>
      changeRequest([item({ kind, decision: "rejected" })], "", "; ").section;
    expect(section("service")).toBe("services_prices");
    expect(section("teaching")).toBe("teaching_groups");
    expect(section("certificate")).toBe("personal_details");
  });

  it("has nothing to send without a rejected item or a note", () => {
    expect(changeRequest([item({})], "  ", "; ")).toEqual({ section: null, reason: "" });
  });
});
