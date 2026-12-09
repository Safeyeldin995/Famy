import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AVATAR_ART, AVATAR_ART_PALETTE } from "@shared/avatar/avatarArt";
import { avatarArtColors, colors } from "../theme";

const uiRoot = join(import.meta.dirname, "..");
const appRoot = join(uiRoot, "../app");

describe("illustrated avatars", () => {
  it("use the same colours as the website, all from theme tokens", () => {
    expect(avatarArtColors).toEqual(AVATAR_ART_PALETTE);
    for (const value of Object.values(avatarArtColors)) {
      expect(Object.values(colors)).toContain(value);
    }
    for (const spec of Object.values(AVATAR_ART)) {
      expect(avatarArtColors[spec.background]).toBeTruthy();
    }
  });

  it("thread the avatar style through every Avatar call site", () => {
    const sites = [
      "customer/CustomerProfilePhoto.tsx",
      "provider/ProviderBookingCard.tsx",
      "chat/ConversationRow.tsx",
      "chat/MessageBubble.tsx",
      "ProviderCard.tsx",
    ].map((file) => join(uiRoot, file));
    sites.push(
      ...[
        "(provider)/pro-chat/[id].tsx",
        "(provider)/(tabs)/dashboard.tsx",
        "(provider)/(tabs)/pro-profile.tsx",
        "(customer)/book/[providerId].tsx",
        "(customer)/provider/[id].tsx",
        "(customer)/booking/[id].tsx",
        "(customer)/chat/[id].tsx",
        "(customer)/(tabs)/bookings.tsx",
        "guest/provider/[id].tsx",
      ].map((file) => join(appRoot, file)),
    );
    for (const file of sites) {
      const source = readFileSync(file, "utf8");
      const avatars = source.match(/<Avatar\b[^>]*>/gs) ?? [];
      expect(avatars.length, file).toBeGreaterThan(0);
      for (const tag of avatars) expect(tag, file).toContain("avatarStyle=");
    }
  });

  it("offer the three choices with stable test ids on both profile screens", () => {
    const setting = readFileSync(join(uiRoot, "AvatarStyleSetting.tsx"), "utf8");
    expect(setting).toContain("testID={`avatar-style-${style}`}");
    expect(setting).toContain("selectionControl.selected");
    for (const screen of ["(customer)/(tabs)/profile.tsx", "(provider)/(tabs)/pro-profile.tsx"]) {
      expect(readFileSync(join(appRoot, screen), "utf8")).toContain("<AvatarStyleSetting");
    }
  });
});
