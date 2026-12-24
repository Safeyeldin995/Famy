// @vitest-environment jsdom
import { cleanup, render } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Track } from "livekit-client";
import { RemotePeopleTiles, TrackVideo } from "../OnlineSessionTiles";

afterEach(cleanup);
const track = () => ({ attach: vi.fn(), detach: vi.fn() }) as unknown as Track;

it("leaves playing the video to the SDK (Safari in Low Power Mode covers an autoplay video)", () => {
  render(<TrackVideo track={track()} />);
  expect(document.querySelector("video")!.hasAttribute("autoplay")).toBe(false);
});

it("shows a shared screen whole, and still plays the sound by itself", () => {
  render(
    <RemotePeopleTiles
      people={[
        {
          identity: "provider:u2",
          camera: null,
          screens: [{ sid: "s", track: track() }],
          audio: [{ sid: "a", track: track() }],
        },
      ]}
    />,
  );
  expect(document.querySelector("video")!.className).toContain("object-contain");
  expect(document.querySelector("audio")!.hasAttribute("autoplay")).toBe(true);
});
