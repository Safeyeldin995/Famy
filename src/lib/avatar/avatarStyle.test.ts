import { describe, expect, it } from "vitest";
import { AVATAR_ART, AVATAR_ART_PALETTE } from "./avatarArt";
import { avatarArtKind, normalizeAvatarStyle } from "./avatarStyle";

describe("avatar style", () => {
  it("accepts only the two sign-up genders", () => {
    expect(normalizeAvatarStyle("male")).toBe("male");
    expect(normalizeAvatarStyle("female")).toBe("female");
    for (const value of [null, undefined, "", "Male", "neutral", "initial", 1]) {
      expect(normalizeAvatarStyle(value)).toBeNull();
    }
  });

  it("defaults to the neutral silhouette and never guesses gender", () => {
    expect(avatarArtKind(null)).toBe("neutral");
    expect(avatarArtKind(undefined)).toBe("neutral");
    expect(avatarArtKind("other")).toBe("neutral");
    // The retired first-letter choice now shows the silhouette too.
    expect(avatarArtKind("initial")).toBe("neutral");
  });

  it("shows the man or woman picked at sign-up", () => {
    expect(avatarArtKind("male")).toBe("male");
    expect(avatarArtKind("female")).toBe("female");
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
