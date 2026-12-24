import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const config = JSON.parse(readFileSync(new URL("../../../app.json", import.meta.url), "utf8")).expo;
const room = readFileSync(new URL("../OnlineSessionRoom.tsx", import.meta.url), "utf8");

it("the lesson's sound continues when the iPhone locks", () => {
  // LiveKit keeps the call alive in the background only with this mode. `voip` needs
  // CallKit, which Famy does not use, and Apple refuses the mode without it.
  expect(config.ios.infoPlist.UIBackgroundModes).toContain("audio");
  expect(config.ios.infoPlist.UIBackgroundModes).not.toContain("voip");
  // registerGlobals() configures the iOS audio session (playAndRecord) for the call by itself,
  // unless it is told not to; the session is released when the lesson screen closes.
  expect(room).toMatch(/registerGlobals\(\)/);
  expect(room).toContain("AudioSession.startAudioSession()");
  expect(room).toContain("AudioSession.stopAudioSession()");
});

it("adds nothing to Android", () => {
  expect(config.android.permissions).toBeUndefined();
});
