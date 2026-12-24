import { useCallback, useEffect, useRef, useState } from "react";
import { ConnectionState, Room, RoomEvent, Track, type LocalTrack } from "livekit-client";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PrimaryButton } from "@/components/famio/ui";
import { fetchOnlineSessionToken } from "@/lib/online/onlineSessionApi";
import {
  onlineSessionTokenErrorKey,
  isMediaDeviceErrorMessage,
} from "@/lib/online/onlineWebSessionMessage";
import { sessionJoinWindow } from "@/lib/livekit/sessionAccess";
import {
  OnlineWebSessionPreJoin,
  type PreJoinChoice,
} from "@/components/online/OnlineWebSessionPreJoin";
import {
  readRemotePeople,
  REMOTE_CHANGE_EVENTS,
  RemotePeopleTiles,
  TrackVideo,
  type RemotePerson,
} from "@/components/online/OnlineSessionTiles";

type Props = {
  bookingId: string;
  displayName?: string;
  /** The other person's name from the booking, shown while there is no picture of them. */
  otherName?: string | null;
  startAt: Date;
  endAt: Date;
  onLeave: () => void;
};

type Phase = "prejoin" | "connecting" | "live" | "error";

const ownCameraTrack = (room: Room): Track | null =>
  room.localParticipant.getTrackPublication(Track.Source.Camera)?.track ?? null;

export function OnlineWebSessionRoom({
  bookingId,
  displayName,
  otherName,
  startAt,
  endAt,
  onLeave,
}: Props) {
  const { t } = useTranslation();
  const roomRef = useRef<Room | null>(null);
  const [phase, setPhase] = useState<Phase>("prejoin");
  const [prejoin, setPrejoin] = useState<PreJoinChoice | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [mediaRetry, setMediaRetry] = useState(false);
  const [audioOnly, setAudioOnly] = useState(false);
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [people, setPeople] = useState<RemotePerson[]>([]);
  const [ownCamera, setOwnCamera] = useState<Track | null>(null);
  const [connState, setConnState] = useState<ConnectionState>(ConnectionState.Disconnected);
  const [countdownLabel, setCountdownLabel] = useState<string | null>(null);
  const joinWindow = sessionJoinWindow(startAt, endAt);
  const connectStartedRef = useRef(false);
  // Goes up with every connect and every teardown, so a connect that is still waiting can tell
  // that the person has left: it must not enter the room (attendance) or open the camera.
  const connectAttemptRef = useRef(0);
  // My microphone and camera while they are being published: the room does not stop them yet.
  const joiningTracksRef = useRef<LocalTrack[]>([]);
  const [playBlocked, setPlayBlocked] = useState(false);

  const toggleMic = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !micEnabled;
    try {
      await room.localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
    } catch {
      toast.error(t("onlineSession.controlFailed"));
    }
  }, [micEnabled, t]);

  const toggleCam = useCallback(async () => {
    const room = roomRef.current;
    if (!room) return;
    const next = !camEnabled;
    try {
      await room.localParticipant.setCameraEnabled(next);
      setCamEnabled(next);
      setAudioOnly(!next);
      // Rejoining uses the last choice.
      setPrejoin({ audioOnly: !next });
      setOwnCamera(ownCameraTrack(room));
    } catch {
      toast.error(t("onlineSession.controlFailed"));
    }
  }, [camEnabled, t]);

  const startPlayback = useCallback(async () => {
    const room = roomRef.current;
    try {
      // Both start inside the press itself, or the browser refuses the second one.
      await Promise.all([room?.startAudio(), room?.startVideo()]);
    } catch {
      toast.error(t("onlineSession.controlFailed"));
    }
  }, [t]);

  const teardownRoom = useCallback(() => {
    connectAttemptRef.current += 1;
    for (const track of joiningTracksRef.current) track.stop();
    joiningTracksRef.current = [];
    const room = roomRef.current;
    if (!room) return;
    room.removeAllListeners();
    void room.disconnect();
    roomRef.current = null;
    setPeople([]);
    setOwnCamera(null);
    setPlayBlocked(false);
  }, []);

  const connectLive = useCallback(
    async (choice: PreJoinChoice) => {
      teardownRoom();
      const attempt = connectAttemptRef.current;
      const left = () => connectAttemptRef.current !== attempt;
      setErrorMessage(null);
      setMediaRetry(false);
      setAudioOnly(choice.audioOnly);

      const token = await fetchOnlineSessionToken({ bookingId, displayName });
      if (left()) return;
      if (token.ok === false) {
        const key = onlineSessionTokenErrorKey(token.error);
        setErrorMessage(key ? t(key) : t("onlineSession.errors.server_error"));
        setPhase("error");
        return;
      }

      const room = new Room({ adaptiveStream: true, dynacast: true });
      roomRef.current = room;

      const refreshPeople = () => setPeople(readRemotePeople(room));
      for (const event of REMOTE_CHANGE_EVENTS) room.on(event, refreshPeople);
      // The SDK empties the room on a final disconnect without a ParticipantDisconnected per person.
      room.on(RoomEvent.Disconnected, () => {
        refreshPeople();
        setOwnCamera(null);
        setPlayBlocked(false);
      });
      const refreshBlocked = () => setPlayBlocked(!room.canPlaybackAudio || !room.canPlaybackVideo);
      room.on(RoomEvent.AudioPlaybackStatusChanged, refreshBlocked);
      room.on(RoomEvent.VideoPlaybackStatusChanged, refreshBlocked);
      room.on(RoomEvent.ConnectionStateChanged, (s) => setConnState(s));

      try {
        await room.connect(token.url, token.token);
        if (left()) return;
        const camera = !choice.audioOnly;
        if (micEnabled || camera) {
          const me = room.localParticipant;
          const tracks = await me.createTracks({ audio: micEnabled, video: camera });
          if (left()) {
            for (const track of tracks) track.stop();
            return;
          }
          joiningTracksRef.current = tracks;
          await Promise.all(tracks.map((track) => me.publishTrack(track)));
          if (left()) return;
          joiningTracksRef.current = [];
        }
        setOwnCamera(ownCameraTrack(room));
        setCamEnabled(camera);
        refreshPeople();
        setPhase("live");
      } catch (e) {
        if (left()) return;
        const msg = e instanceof Error ? e.message : "connect_failed";
        if (isMediaDeviceErrorMessage(msg)) {
          setMediaRetry(true);
          setErrorMessage(t("onlineSession.mediaErrorBody"));
        } else {
          setErrorMessage(t("onlineSession.roomErrorBody"));
        }
        setPhase("error");
        teardownRoom();
      }
    },
    [bookingId, displayName, micEnabled, t, teardownRoom],
  );

  useEffect(() => {
    return () => teardownRoom();
  }, [teardownRoom]);

  useEffect(() => {
    if (phase === "prejoin") connectStartedRef.current = false;
  }, [phase]);

  useEffect(() => {
    if (phase !== "connecting" || !prejoin || connectStartedRef.current) return;
    connectStartedRef.current = true;
    void connectLive(prejoin);
  }, [phase, prejoin, connectLive]);

  useEffect(() => {
    if (phase !== "live") return;
    const tick = () => {
      const now = Date.now();
      if (now > joinWindow.closesAt.getTime()) {
        teardownRoom();
        onLeave();
        return;
      }
      const remaining = Math.max(0, endAt.getTime() - now);
      const mins = Math.ceil(remaining / 60_000);
      setCountdownLabel(
        mins > 0 ? t("onlineWeb.session.lessonEndsIn", { minutes: String(mins) }) : null,
      );
    };
    tick();
    const id = setInterval(tick, 30_000);
    return () => clearInterval(id);
  }, [phase, endAt, joinWindow.closesAt, onLeave, t, teardownRoom]);

  // The screen stays on during the lesson: a locked phone silences its microphone. The browser
  // drops the lock whenever the page is hidden, so it is asked for again on return.
  useEffect(() => {
    if (phase !== "live" || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let done = false;
    const keepOn = async () => {
      if (document.visibilityState !== "visible") return;
      try {
        const next = await navigator.wakeLock.request("screen");
        void (done ? next : lock)?.release();
        lock = next;
      } catch {
        // Refused (for example on low battery): the lesson goes on without it.
      }
    };
    void keepOn();
    document.addEventListener("visibilitychange", keepOn);
    return () => {
      done = true;
      document.removeEventListener("visibilitychange", keepOn);
      void lock?.release();
    };
  }, [phase]);

  if (phase === "prejoin") {
    return (
      <OnlineWebSessionPreJoin
        onCancel={onLeave}
        onReady={(choice) => {
          setPrejoin(choice);
          setPhase("connecting");
        }}
      />
    );
  }

  return (
    <div className="flex min-h-[60vh] flex-col rounded-[1.375rem] bg-[var(--site-plum)] text-white shadow-[var(--site-card-shadow)]">
      {connState === ConnectionState.Reconnecting ? (
        <div className="bg-coral/90 px-4 py-2 text-center text-pro-13 font-bold">
          {t("onlineWeb.session.reconnecting")}
        </div>
      ) : null}
      {connState === ConnectionState.Disconnected && phase === "live" ? (
        <div className="flex flex-wrap items-center justify-center gap-2 bg-coral/90 px-4 py-2 text-pro-13">
          <span>{t("onlineWeb.session.disconnected")}</span>
          <button
            type="button"
            className="underline"
            onClick={() => {
              if (!prejoin) return;
              connectStartedRef.current = false;
              setPhase("connecting");
            }}
          >
            {t("onlineWeb.session.rejoin")}
          </button>
        </div>
      ) : null}
      {playBlocked ? (
        <div className="px-4 pt-4">
          <PrimaryButton className="h-11 w-full" onClick={() => void startPlayback()}>
            {t("onlineSession.startPlayback")}
          </PrimaryButton>
        </div>
      ) : null}
      <div className="grid flex-1 gap-3 p-4 md:grid-cols-2">
        <div className="relative aspect-video overflow-hidden rounded-2xl bg-black/40">
          {!audioOnly ? (
            ownCamera ? (
              <TrackVideo track={ownCamera} muted />
            ) : null
          ) : (
            <div className="flex h-full items-center justify-center px-4 text-center text-pro-13 text-white/80">
              {t("onlineSession.audioOnlyBanner")}
            </div>
          )}
          <p className="absolute bottom-2 start-2 rounded bg-black/50 px-2 py-1 text-pro-12">
            {t("onlineSession.preJoinCamera")}
          </p>
        </div>
        <div className="relative min-h-[12rem] space-y-2 overflow-hidden rounded-2xl bg-black/40 p-2">
          <RemotePeopleTiles people={people} otherName={otherName} />
          {phase === "live" && connState === ConnectionState.Connected && people.length === 0 ? (
            <p className="flex min-h-[10rem] items-center justify-center text-pro-13 text-white/70">
              {t("onlineSession.waitingForOther")}
            </p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-1 flex-col items-center justify-center gap-3 p-6">
        {phase === "connecting" ? <p>{t("common.loading")}</p> : null}
        {errorMessage ? (
          <div className="max-w-md space-y-3 text-center">
            <p className="text-pro-14 text-brand-text">{errorMessage}</p>
            {mediaRetry ? (
              <div className="flex flex-wrap justify-center gap-2">
                <PrimaryButton
                  className="h-10"
                  onClick={() => {
                    setPrejoin({ audioOnly: true });
                    connectStartedRef.current = false;
                    setPhase("connecting");
                  }}
                >
                  {t("onlineWeb.session.continueAudioOnly")}
                </PrimaryButton>
                <button
                  type="button"
                  className="text-pro-13 font-bold underline"
                  onClick={() => {
                    if (!prejoin) return;
                    connectStartedRef.current = false;
                    setPhase("connecting");
                  }}
                >
                  {t("onlineSession.retry")}
                </button>
              </div>
            ) : (
              <button
                type="button"
                className="text-pro-13 font-bold underline"
                onClick={() => {
                  if (!prejoin) return;
                  connectStartedRef.current = false;
                  setPhase("connecting");
                }}
              >
                {t("onlineSession.retry")}
              </button>
            )}
          </div>
        ) : null}
        {phase === "live" && !errorMessage ? (
          <>
            <p className="text-pro-15 font-bold">{t("onlineWeb.walkthrough.roomLive")}</p>
            {countdownLabel ? <p className="text-pro-13 text-white/70">{countdownLabel}</p> : null}
          </>
        ) : null}
      </div>
      {phase === "live" && !errorMessage ? (
        <div className="flex flex-wrap gap-2 border-t border-white/10 p-4">
          <button
            type="button"
            className="rounded-full bg-white/10 px-4 py-2 text-pro-13 font-bold"
            onClick={() => void toggleMic()}
          >
            {micEnabled ? t("onlineSession.mute") : t("onlineSession.unmute")}
          </button>
          <button
            type="button"
            className="rounded-full bg-white/10 px-4 py-2 text-pro-13 font-bold"
            onClick={() => void toggleCam()}
          >
            {camEnabled ? t("onlineSession.cameraOff") : t("onlineSession.cameraOn")}
          </button>
          <PrimaryButton className="ms-auto h-11 min-w-[8rem]" onClick={onLeave}>
            {t("onlineSession.leave")}
          </PrimaryButton>
        </div>
      ) : null}
    </div>
  );
}
