import { describe, expect, it } from "vitest";
import { AVATAR_ART, AVATAR_ART_PALETTE } from "./avatarArt";
import { avatarFallback, avatarInitial, normalizeAvatarStyle } from "./avatarStyle";

describe("avatar style", () => {
  it("accepts only the three stored values", () => {
    expect(normalizeAvatarStyle("male")).toBe("male");
    expect(normalizeAvatarStyle("female")).toBe("female");
    expect(normalizeAvatarStyle("initial")).toBe("initial");
    for (const value of [null, undefined, "", "Male", "neutral", 1]) {
      expect(normalizeAvatarStyle(value)).toBeNull();
    }
  });

  it("defaults to the neutral silhouette and never guesses gender", () => {
    expect(avatarFallback(null, "منى")).toEqual({ kind: "art", art: "neutral" });
    expect(avatarFallback(undefined, "Ahmed")).toEqual({ kind: "art", art: "neutral" });
    expect(avatarFallback("other", "Ahmed")).toEqual({ kind: "art", art: "neutral" });
  });

  it("shows the chosen character or the first letter", () => {
    expect(avatarFallback("male", "Ahmed")).toEqual({ kind: "art", art: "male" });
    expect(avatarFallback("female", "منى")).toEqual({ kind: "art", art: "female" });
    expect(avatarFallback("initial", "  منى")).toEqual({ kind: "initial", letter: "م" });
    expect(avatarFallback("initial", "")).toEqual({ kind: "art", art: "neutral" });
  });

  it("takes the whole first character", () => {
    expect(avatarInitial("😀 Sam")).toBe("😀");
    expect(avatarInitial(null)).toBe("");
  });

  it("draws every layer with a known colour", () => {
    for (const spec of Object.values(AVATAR_ART)) {
      expect(AVATAR_ART_PALETTE[spec.background]).toMatch(/^#[0-9A-F]{6}$/);
      for (const layer of spec.layers) {
        expect(layer.fill || layer.stroke).toBeTruthy();
        if (layer.fill) expect(AVATAR_ART_PALETTE[layer.fill]).toBeTruthy();
        if (layer.stroke) expect(AVATAR_ART_PALETTE[layer.stroke]).toBeTruthy();
      }
    }
  });
});
