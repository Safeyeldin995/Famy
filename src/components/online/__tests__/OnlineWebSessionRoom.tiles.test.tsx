// @vitest-environment jsdom
/**
 * The other person's tile over joins, leaves, camera changes and reconnects.
 *
 * The room, participants, publications and tracks are the real livekit-client classes; only the
 * network (`connect`) and the devices are replaced. That matters: the SDK detaches a track's
 * elements before it fires TrackUnsubscribed, which a mocked `detach()` hid.
 */
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { ParticipantInfo, TrackSource, TrackType } from "@livekit/protocol";
import i18n from "@/lib/i18n";
import { OnlineWebSessionRoom } from "../OnlineWebSessionRoom";

const rooms = vi.hoisted(() => [] as unknown[]);
const net = vi.hoisted(() => ({
  token: Promise.resolve() as Promise<void>,
  connect: Promise.resolve() as Promise<void>,
  mic: [] as boolean[],
  camera: [] as boolean[],
}));

vi.mock("@/lib/online/onlineSessionApi", () => ({
  fetchOnlineSessionToken: async () => {
    await net.token;
    return { ok: true, url: "wss://lk", token: "tok" };
  },
}));

vi.mock("livekit-client", async (original) => {
  const actual = await original<typeof import("livekit-client")>();
  const { TrackEvent, Track, LocalVideoTrack } = actual;
  class OfflineRoom extends actual.Room {
    constructor(options?: ConstructorParameters<typeof actual.Room>[0]) {
      // jsdom has no layout, so the adaptive stream observers have nothing to watch.
      super({ ...options, adaptiveStream: false });
      rooms.push(this);
      const camera = new LocalVideoTrack(new FakeMediaTrack("video") as never, undefined, true);
      let published = false;
      Object.assign(this.localParticipant, {
        setMicrophoneEnabled: async (on: boolean) => void net.mic.push(on),
        setCameraEnabled: async (on: boolean) => {
          net.camera.push(on);
          published ||= on;
          camera.isMuted = !on;
          camera.emit(on ? TrackEvent.Unmuted : TrackEvent.Muted, camera);
        },
        getTrackPublication: (source: string) =>
          source === Track.Source.Camera && published ? { track: camera } : undefined,
      });
    }
    override connect = async () => {
      await net.connect;
      (
        this as unknown as { setAndEmitConnectionState: (s: string) => void }
      ).setAndEmitConnectionState("connected");
    };
    override disconnect = async () => undefined;
  }
  return { ...actual, Room: OfflineRoom };
});

class FakeMediaTrack extends EventTarget {
  enabled = true;
  muted = false;
  readyState = "live";
  id = Math.random().toString(36).slice(2);
  constructor(public kind: "audio" | "video") {
    super();
  }
  stop() {
    this.readyState = "ended";
  }
  getSettings = () => ({});
  getConstraints = () => ({});
}

class FakeMediaStream extends EventTarget {
  id = Math.random().toString(36).slice(2);
  constructor(private tracks: FakeMediaTrack[] = []) {
    super();
  }
  getTracks = () => this.tracks;
  getVideoTracks = () => this.tracks.filter((t) => t.kind === "video");
  getAudioTracks = () => this.tracks.filter((t) => t.kind === "audio");
  addTrack = (t: FakeMediaTrack) => void this.tracks.push(t);
  removeTrack = (t: FakeMediaTrack) => void (this.tracks = this.tracks.filter((x) => x !== t));
}

beforeAll(() => {
  vi.stubGlobal("MediaStream", FakeMediaStream);
  Object.defineProperty(HTMLMediaElement.prototype, "srcObject", { writable: true, value: null });
  HTMLMediaElement.prototype.play = async () => undefined;
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: async () => new FakeMediaStream([new FakeMediaTrack("video")]),
      enumerateDevices: async () => [],
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    },
  });
});

beforeEach(async () => {
  rooms.length = 0;
  Object.assign(net, { token: Promise.resolve(), connect: Promise.resolve(), mic: [], camera: [] });
  await i18n.changeLanguage("ar");
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** The parts of the SDK room that the network normally drives. */
type RoomInternals = {
  getOrCreateParticipant: (identity: string, info: ParticipantInfo) => RemoteInternals;
  handleDisconnect: () => void;
  handleParticipantDisconnected: (identity: string, p: RemoteInternals) => void;
};
type RemoteInternals = {
  updateInfo: (info: ParticipantInfo) => boolean;
  addSubscribedMediaTrack: (t: unknown, sid: string, s: unknown, r: unknown) => void;
};
type TrackSpec = { sid: string; source: TrackSource; muted?: boolean };

const TEACHER = "provider:u2";
let visit = 0;

function info(tracks: TrackSpec[]) {
  return new ParticipantInfo({
    sid: `PA_${visit}`,
    identity: TEACHER,
    name: "Provider",
    tracks: tracks.map((t) => ({
      sid: t.sid,
      source: t.source,
      muted: t.muted ?? false,
      type: t.source === TrackSource.MICROPHONE ? TrackType.AUDIO : TrackType.VIDEO,
    })),
  });
}

const cam = (extra: Partial<TrackSpec> = {}): TrackSpec => ({
  sid: `TR_cam${visit}`,
  source: TrackSource.CAMERA,
  ...extra,
});
const mic = (): TrackSpec => ({ sid: `TR_mic${visit}`, source: TrackSource.MICROPHONE });

function arrive(p: RemoteInternals, t: TrackSpec) {
  const media = new FakeMediaTrack(t.source === TrackSource.MICROPHONE ? "audio" : "video");
  p.addSubscribedMediaTrack(media, t.sid, new FakeMediaStream([media]), {
    getStats: async () => new Map(),
  });
}

/** The teacher enters; the media of every published track arrives. */
function enter(room: RoomInternals, tracks?: TrackSpec[], withMedia = true) {
  visit += 1;
  const list = tracks ?? [mic(), cam()];
  let p!: RemoteInternals;
  act(() => {
    p = room.getOrCreateParticipant(TEACHER, info(list));
    if (withMedia) for (const t of list) arrive(p, t);
  });
  return p;
}

const leave = (room: RoomInternals, p: RemoteInternals) =>
  act(() => room.handleParticipantDisconnected(TEACHER, p));

const tiles = () => [...document.querySelectorAll<HTMLElement>("[data-lk-remote-tile]")];
const remoteVideo = () => tiles()[0]?.querySelector("video") ?? null;
const firstFrame = () => act(() => void remoteVideo()!.dispatchEvent(new Event("loadeddata")));

async function pressJoin() {
  const user = userEvent.setup();
  const view = render(
    <OnlineWebSessionRoom
      bookingId="b1"
      otherName="سارة علي"
      startAt={new Date(Date.now() - 60_000)}
      endAt={new Date(Date.now() + 3_600_000)}
      onLeave={() => {}}
    />,
  );
  const go = screen.getByRole("button", { name: "ادخل الآن" });
  await waitFor(() => expect(go).toHaveProperty("disabled", false));
  await user.click(go);
  return { user, view };
}

async function joinRoom() {
  const { user } = await pressJoin();
  await screen.findByRole("button", { name: "الخروج من الحصة" });
  return { user, room: rooms.at(-1) as RoomInternals };
}

describe("the other person's tile", () => {
  it("goes when they leave and is one tile again after each return", async () => {
    const { room } = await joinRoom();
    for (let i = 0; i < 3; i += 1) {
      const p = enter(room);
      expect(tiles()).toHaveLength(1);
      expect(document.querySelectorAll("audio")).toHaveLength(1);
      expect(remoteVideo()!.srcObject).not.toBeNull();
      leave(room, p);
      expect(tiles()).toHaveLength(0);
      expect(document.querySelectorAll("audio")).toHaveLength(0);
      screen.getByText("بانتظار دخول الطرف الآخر");
    }
  });

  it("stays one tile when the camera track is replaced", async () => {
    const { room } = await joinRoom();
    const p = enter(room);
    const next = cam({ sid: "TR_cam_new" });
    act(() => {
      p.updateInfo(info([mic(), cam(), next]));
      arrive(p, next);
    });
    expect(tiles()).toHaveLength(1);
    act(() => void p.updateInfo(info([mic(), next])));
    expect(tiles()).toHaveLength(1);
    expect(tiles()[0].querySelectorAll("video")).toHaveLength(1);
    expect(remoteVideo()!.srcObject).not.toBeNull();
    expect(document.querySelectorAll("audio")).toHaveLength(1);
  });

  it("stays one tile when the room reconnects from scratch", async () => {
    const { room } = await joinRoom();
    const before = enter(room);
    act(() => room.handleParticipantDisconnected(TEACHER, before));
    enter(room);
    expect(tiles()).toHaveLength(1);
    expect(document.querySelectorAll("audio")).toHaveLength(1);
  });

  it("goes when my own connection ends for good", async () => {
    const { room } = await joinRoom();
    enter(room);
    act(() => room.handleDisconnect());
    screen.getByRole("button", { name: "إعادة الدخول" });
    expect(screen.queryByText("بانتظار دخول الطرف الآخر")).toBeNull();
    expect(tiles()).toHaveLength(0);
    expect(document.querySelectorAll("video, audio")).toHaveLength(0);
  });

  it("shows a shared screen beside the camera, and removes it when sharing ends", async () => {
    const { room } = await joinRoom();
    const p = enter(room);
    const share: TrackSpec = { sid: "TR_screen", source: TrackSource.SCREEN_SHARE };
    act(() => {
      p.updateInfo(info([mic(), cam(), share]));
      arrive(p, share);
    });
    expect(tiles()).toHaveLength(2);
    act(() => void p.updateInfo(info([mic(), cam()])));
    expect(tiles()).toHaveLength(1);
  });
});

describe("when there is no picture of the other person", () => {
  it("shows their name and that the camera is off, then the video again", async () => {
    const { room } = await joinRoom();
    const p = enter(room);
    firstFrame();
    expect(tiles()[0].textContent).toBe("");

    act(() => void p.updateInfo(info([mic(), cam({ muted: true })])));
    expect(tiles()[0].textContent).toContain("سارة علي");
    expect(tiles()[0].textContent).toContain("الكاميرا مغلقة");

    act(() => void p.updateInfo(info([mic(), cam()])));
    firstFrame();
    expect(tiles()[0].textContent).toBe("");
    expect(remoteVideo()!.srcObject).not.toBeNull();
  });

  it("says the same in English", async () => {
    const { room } = await joinRoom();
    enter(room, [mic(), cam({ muted: true })]);
    await act(() => i18n.changeLanguage("en"));
    expect(tiles()[0].textContent).toContain("Camera is off");
  });

  it("shows their name before the first video arrives, without claiming the camera is off", async () => {
    const { room } = await joinRoom();
    enter(room, [mic(), cam()], false);
    expect(tiles()).toHaveLength(1);
    expect(tiles()[0].textContent).toContain("سارة علي");
    expect(tiles()[0].textContent).not.toContain("الكاميرا مغلقة");
  });

  it("shows only the name of someone who has just joined, and says the camera is off after a while", async () => {
    const { room } = await joinRoom();
    vi.useFakeTimers();
    enter(room, [mic()]);
    expect(tiles()).toHaveLength(1);
    // Nothing published yet: they may be joining with the camera on.
    expect(tiles()[0].textContent).toBe("سارة علي");
    act(() => void vi.advanceTimersByTime(3_000));
    expect(tiles()[0].textContent).toContain("الكاميرا مغلقة");
  });
});

describe("own controls", () => {
  it("name the action, not the state", async () => {
    const { user } = await joinRoom();
    await user.click(screen.getByRole("button", { name: "إغلاق الكاميرا" }));
    await user.click(await screen.findByRole("button", { name: "تشغيل الكاميرا" }));
    await screen.findByRole("button", { name: "إغلاق الكاميرا" });
    await user.click(screen.getByRole("button", { name: "كتم الميكروفون" }));
    await screen.findByRole("button", { name: "إلغاء كتم الميكروفون" });
    // A label that changes with the state must not also carry a pressed state.
    for (const b of screen.getAllByRole("button"))
      expect(b.hasAttribute("aria-pressed")).toBe(false);
  });

  it("rejoining keeps the microphone muted and the camera off", async () => {
    const { user, room } = await joinRoom();
    await user.click(screen.getByRole("button", { name: "كتم الميكروفون" }));
    await user.click(screen.getByRole("button", { name: "إغلاق الكاميرا" }));
    await screen.findByRole("button", { name: "تشغيل الكاميرا" });
    act(() => room.handleDisconnect());
    Object.assign(net, { mic: [], camera: [] });
    await user.click(screen.getByRole("button", { name: "إعادة الدخول" }));
    // The buttons and what is really sent must agree.
    await screen.findByRole("button", { name: "إلغاء كتم الميكروفون" });
    await screen.findByRole("button", { name: "تشغيل الكاميرا" });
    expect(rooms).toHaveLength(2);
    expect(net.mic).toEqual([false]);
    expect(net.camera).toEqual([false]);
  });

  it("offers one button for the sound only while the browser blocks it", async () => {
    const { user, room } = await joinRoom();
    const sdk = room as unknown as {
      startAudio: () => Promise<void>;
      handleAudioPlaybackFailed: (e: unknown) => void;
      handleAudioPlaybackStarted: () => void;
    };
    expect(screen.queryByRole("button", { name: "تشغيل الصوت" })).toBeNull();
    act(() => sdk.handleAudioPlaybackFailed(new Error("NotAllowedError")));
    const start = vi.fn(async () => sdk.handleAudioPlaybackStarted());
    sdk.startAudio = start;
    await user.click(screen.getByRole("button", { name: "تشغيل الصوت" }));
    expect(start).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("button", { name: "تشغيل الصوت" })).toBeNull();
  });

  it("shows my own picture again after the camera was off", async () => {
    const { user } = await joinRoom();
    await user.click(screen.getByRole("button", { name: /إغلاق الكاميرا|الكاميرا مغلقة/ }));
    await user.click(await screen.findByRole("button", { name: /تشغيل الكاميرا|الكاميرا تعمل/ }));
    await screen.findByRole("button", { name: /إغلاق الكاميرا|الكاميرا مغلقة/ });
    expect(document.querySelector("video")!.srcObject).not.toBeNull();
  });
});

describe("leaving before the room is open", () => {
  const gate = () => {
    let open!: () => void;
    return { wait: new Promise<void>((r) => (open = r)), open: () => act(async () => open()) };
  };

  it("never enters the room when the person left while the token was loading", async () => {
    const token = gate();
    net.token = token.wait;
    const { view } = await pressJoin();
    view.unmount();
    await token.open();
    expect(rooms).toHaveLength(0);
  });

  it("never opens the microphone or camera when the person left while connecting", async () => {
    const connect = gate();
    net.connect = connect.wait;
    const { view } = await pressJoin();
    await waitFor(() => expect(rooms).toHaveLength(1));
    view.unmount();
    await connect.open();
    expect(net.mic).toEqual([]);
    expect(net.camera).toEqual([]);
  });
});
