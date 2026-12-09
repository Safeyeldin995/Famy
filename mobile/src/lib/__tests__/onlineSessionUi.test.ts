import { describe, expect, it } from "vitest";
import {
  cameraButtonLabelKey,
  canOfferScreenShare,
  isBeforeJoinWindow,
  isJoinWindowOpen,
  JOIN_OPENS_BEFORE_MINUTES,
  JOIN_WINDOW_TICK_MS,
  micButtonLabelKey,
  readJsonBody,
} from "../onlineSessionUi";

describe("mic and camera labels (#749)", () => {
  it("name the current state the same way for both controls", () => {
    expect(micButtonLabelKey(true)).toBe("onlineSession.micOn");
    expect(micButtonLabelKey(false)).toBe("onlineSession.micOff");
    expect(cameraButtonLabelKey(true)).toBe("onlineSession.cameraOn");
    expect(cameraButtonLabelKey(false)).toBe("onlineSession.cameraOff");
  });
});

describe("canOfferScreenShare", () => {
  it("is teacher-only and iOS-only (no Android foreground service)", () => {
    expect(canOfferScreenShare("ios", "provider")).toBe(true);
    expect(canOfferScreenShare("android", "provider")).toBe(false);
    expect(canOfferScreenShare("ios", "customer")).toBe(false);
    expect(canOfferScreenShare("ios", undefined)).toBe(false);
  });
});

describe("isJoinWindowOpen", () => {
  const start = "2026-12-01T10:00:00.000Z";
  const end = "2026-12-01T11:00:00.000Z";
  it("opens as time passes, so a ticking clock reveals the join button", () => {
    const early = new Date("2026-12-01T09:00:00.000Z");
    const during = new Date("2026-12-01T10:30:00.000Z");
    expect(isJoinWindowOpen(start, end, early)).toBe(false);
    expect(isJoinWindowOpen(start, end, during)).toBe(true);
    expect(JOIN_WINDOW_TICK_MS).toBeLessThanOrEqual(60_000);
  });
  it("is closed for invalid dates", () => {
    expect(isJoinWindowOpen("nope", end, new Date())).toBe(false);
  });
});

describe("readJsonBody", () => {
  it("returns null for a non-JSON (HTML) error page instead of throwing", async () => {
    await expect(
      readJsonBody({ json: () => Promise.reject(new SyntaxError("Unexpected token <")) }),
    ).resolves.toBeNull();
    await expect(readJsonBody({ json: () => Promise.resolve({ ok: true }) })).resolves.toEqual({
      ok: true,
    });
  });
});

describe("isBeforeJoinWindow", () => {
  const start = "2026-12-01T10:00:00.000Z";
  const end = "2026-12-01T11:00:00.000Z";
  it("is true only before the room opens", () => {
    expect(isBeforeJoinWindow(start, end, new Date("2026-12-01T09:00:00.000Z"))).toBe(true);
    expect(isBeforeJoinWindow(start, end, new Date("2026-12-01T09:55:00.000Z"))).toBe(false);
    expect(isBeforeJoinWindow(start, end, new Date("2026-12-01T12:00:00.000Z"))).toBe(false);
    expect(isBeforeJoinWindow("nope", end, new Date())).toBe(false);
    expect(JOIN_OPENS_BEFORE_MINUTES).toBe(10);
  });
});
