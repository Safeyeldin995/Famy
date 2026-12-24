// @vitest-environment jsdom
/** The app's lesson room: who is shown when there is no picture, and what the buttons are called. */
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

type Person = { identity: string; isLocal?: boolean };
type Ref = {
  participant: Person;
  publication: { trackSid: string; isMuted: boolean; track?: object };
  source: string;
};
const room = vi.hoisted(() => ({ tracks: [] as unknown[], remotes: [] as unknown[] }));
const local = vi.hoisted(() => ({
  identity: "customer:u1",
  isLocal: true,
  on: () => undefined,
  off: () => undefined,
  setCameraEnabled: async () => undefined,
  setMicrophoneEnabled: async () => undefined,
  getTrackPublication: () => undefined,
}));

vi.mock("@livekit/react-native", () => ({
  AudioSession: { startAudioSession: () => undefined, stopAudioSession: () => undefined },
  LiveKitRoom: ({ children }: { children?: ReactNode }) => children,
  VideoTrack: ({ trackRef }: { trackRef: Ref }) =>
    createElement("video", { "data-sid": trackRef.publication.trackSid }),
  registerGlobals: () => undefined,
  useLocalParticipant: () => ({ localParticipant: local }),
  useRemoteParticipants: () => room.remotes,
  useRoomContext: () => ({ disconnect: () => undefined }),
  useTracks: () => room.tracks,
}));
vi.mock("react-native", () => ({
  Alert: {},
  Linking: {},
  Platform: { OS: "android" },
  StyleSheet: { create: (s: unknown) => s },
  View: ({ children, testID }: { children?: ReactNode; testID?: string }) =>
    createElement("div", { "data-testid": testID }, children),
  Pressable: (p: {
    children?: ReactNode;
    onPress?: () => void;
    accessibilityLabel?: string;
    accessibilityState?: { checked?: boolean };
  }) =>
    createElement(
      "button",
      {
        onClick: p.onPress,
        "aria-label": p.accessibilityLabel,
        "data-checked": p.accessibilityState?.checked,
      },
      p.children,
    ),
}));
vi.mock("lucide-react-native", () => {
  const Icon = () => null;
  return {
    Mic: Icon,
    MicOff: Icon,
    PhoneOff: Icon,
    ScreenShare: Icon,
    SwitchCamera: Icon,
    Video: Icon,
    VideoOff: Icon,
  };
});
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("../Text", () => ({
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
}));
vi.mock("../Button", () => ({ Button: () => null }));
vi.mock("../theme", () => ({ colors: {}, radius: {}, space: {} }));
vi.mock("@/lib/onlineSessionApi", () => ({ reportOnlineSessionAndLeave: async () => undefined }));

const teacher: Person = { identity: "provider:u2" };
const camera = (
  participant: Person,
  sid: string,
  extra: Partial<Ref["publication"]> = {},
): Ref => ({
  participant,
  source: "camera",
  publication: { trackSid: sid, isMuted: false, track: {}, ...extra },
});

let host: HTMLElement;
let root: Root;
async function show() {
  const { OnlineSessionRoom } = await import("../OnlineSessionRoom");
  const props = {
    bookingId: "b1",
    token: "t",
    serverUrl: "ws://x",
    otherName: "سارة علي",
    onLeave: () => undefined,
  };
  flushSync(() => root.render(createElement(OnlineSessionRoom, { ...props })));
}
const videos = () => [...host.querySelectorAll("video")].map((v) => v.dataset.sid);

beforeEach(() => {
  host = document.createElement("div");
  root = createRoot(host);
  room.tracks = [camera(local, "me")];
  room.remotes = [];
});
afterEach(() => root.unmount());

it("shows one tile for the other person after each return and none after they leave", async () => {
  await show();
  for (const sid of ["a", "b"]) {
    room.remotes = [teacher];
    room.tracks = [camera(local, "me"), camera(teacher, sid)];
    await show();
    expect(videos()).toEqual(["me", sid]);
    room.remotes = [];
    room.tracks = [camera(local, "me")];
    await show();
    expect(videos()).toEqual(["me"]);
    expect(host.textContent).toContain("onlineSession.waitingForOther");
  }
});

it("shows the other person's name when their camera is off, then their video again", async () => {
  room.remotes = [teacher];
  room.tracks = [camera(local, "me"), camera(teacher, "a", { isMuted: true })];
  await show();
  expect(videos()).toEqual(["me"]);
  expect(host.textContent).toContain("سارة علي");
  expect(host.textContent).toContain("onlineSession.cameraIsOff");

  room.tracks = [camera(local, "me"), camera(teacher, "a")];
  await show();
  expect(videos()).toEqual(["me", "a"]);
  expect(host.textContent).not.toContain("سارة علي");
});

it("shows the other person's name before their video arrives", async () => {
  room.remotes = [teacher];
  await show();
  expect(host.textContent).toContain("سارة علي");
  room.tracks = [camera(local, "me"), camera(teacher, "a", { track: undefined })];
  await show();
  expect(videos()).toEqual(["me"]);
  expect(host.textContent).toContain("سارة علي");
  expect(host.textContent).not.toContain("onlineSession.cameraIsOff");
});

it("names the camera and microphone buttons by their action, with no checked state", async () => {
  await show();
  const labels = () =>
    [...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label"));
  expect(labels().slice(0, 2)).toEqual(["onlineSession.mute", "onlineSession.cameraOff"]);
  for (const i of [0, 1]) host.querySelectorAll("button")[i].click();
  await vi.waitFor(() =>
    expect(labels().slice(0, 2)).toEqual(["onlineSession.unmute", "onlineSession.cameraOn"]),
  );
  for (const b of host.querySelectorAll("button")) expect(b.dataset.checked).toBeUndefined();
});
