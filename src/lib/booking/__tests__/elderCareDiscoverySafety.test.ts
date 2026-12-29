import { describe, expect, it } from "vitest";
import { elderCareProviderPassesDiscoverySafety } from "../elderCareDiscoverySafety";

describe("elderCareDiscoverySafety", () => {
  it("blocks unlicensed nurses and unknown care types", () => {
    expect(
      elderCareProviderPassesDiscoverySafety(
        { care_type: "nurse", licensed: false },
        null,
        { verified: true },
      ),
    ).toBe(false);
    expect(
      elderCareProviderPassesDiscoverySafety(null, null, { verified: true }),
    ).toBe(false);
    expect(
      elderCareProviderPassesDiscoverySafety(
        { care_type: "nurse", licensed: true },
        null,
        { verified: false },
      ),
    ).toBe(false);
  });

  it("shows licensed nurses and companions when nursing is not required", () => {
    expect(
      elderCareProviderPassesDiscoverySafety(
        { care_type: "nurse", licensed: true },
        false,
        { verified: true },
      ),
    ).toBe(true);
    expect(
      elderCareProviderPassesDiscoverySafety(
        { care_type: "companion", licensed: false },
        false,
        { verified: true },
      ),
    ).toBe(true);
    expect(
      elderCareProviderPassesDiscoverySafety(
        { care_type: "companion", licensed: false },
        true,
        { verified: true },
      ),
    ).toBe(false);
  });
});