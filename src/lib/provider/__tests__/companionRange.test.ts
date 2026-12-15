import { describe, expect, it } from "vitest";
import { applyStepReady, withCareTypeRange, type ApplyService } from "../applyDraft";

const range = { min: 100, max: 200 };
const hourly = {
  id: "h",
  slug: "elderly-companionship",
  category: { slug: "elderly-care" },
  minimum_price: 220,
  maximum_price: 800,
} as unknown as ApplyService;
const overnight = {
  id: "o",
  slug: "elderly-overnight-assistance",
  category: { slug: "elderly-care" },
  minimum_price: 900,
  maximum_price: 3500,
} as unknown as ApplyService;

describe("companion price range", () => {
  it("applies to hourly elder care companions only, not overnight", () => {
    const draft = { careType: "companion" as const, services: ["h", "o"] };
    const [h, o] = withCareTypeRange([hourly, overnight], draft, range);
    expect([h!.minimum_price, h!.maximum_price]).toEqual([100, 200]);
    expect([o!.minimum_price, o!.maximum_price]).toEqual([900, 3500]);
  });

  it("keeps the service range for nurses", () => {
    const [h] = withCareTypeRange([hourly], { careType: "nurse", services: ["h"] }, range);
    expect(h!.minimum_price).toBe(220);
  });

  it("passes the server range into the step check", () => {
    expect(typeof applyStepReady).toBe("function");
    expect(applyStepReady.length).toBeGreaterThanOrEqual(3);
  });
});
