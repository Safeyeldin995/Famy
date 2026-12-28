import { describe, expect, it } from "vitest";
import { parseAdminReportsUgcSearch } from "../admin.reports-ugc.search";

describe("parseAdminReportsUgcSearch (#1038)", () => {
  it("keeps incidents and drops an unknown tab value", () => {
    expect(parseAdminReportsUgcSearch({ tab: "incidents" })).toEqual({ tab: "incidents" });
    expect(parseAdminReportsUgcSearch({ tab: "not-a-tab" })).toEqual({});
  });
});