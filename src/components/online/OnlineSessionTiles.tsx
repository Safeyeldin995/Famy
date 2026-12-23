import { useEffect, useRef, useState } from "react";
import { RoomEvent, Track, type RemoteTrackPublication, type Room } from "livekit-client";
import { useTranslation } from "react-i18next";
import { VideoOff } from "lucide-react";
import { ICON_STROKE } from "@/lib/icons/constants";
import {
  CAMERA_WAIT_MS,
  cameraTileState,
  currentCamera,
  otherPersonFallbackKey,
} from "@/lib/online/lessonTile";

export type RemotePerson = {
  identity: string;
  camera: { sid: string; isMuted: boolean; track?: Track } | null;
  /** A shared screen gets its own tile beside the camera. */
  screens: { sid: string; track: Track }[];
  audio: { sid: string; track: Track }[];
};

/**
 * Every event after which the other side's tracks can differ. The tiles are always rebuilt from the
 * room itself, never from one event: the SDK has already taken a track off its elements when
 * TrackUnsubscribed fires, so that event cannot say which tile to remove.
 */
export const REMOTE_CHANGE_EVENTS = [
  RoomEvent.ParticipantConnected,
  RoomEvent.ParticipantDisconnected,
  RoomEvent.TrackPublished,
  RoomEvent.TrackUnpublished,
  RoomEvent.TrackSubscribed,
  RoomEvent.TrackUnsubscribed,
  RoomEvent.TrackSubscriptionStatusChanged,
  RoomEvent.TrackMuted,
  RoomEvent.TrackUnmuted,
  RoomEvent.Reconnected,
] as const;

/** Who else is in the room and what they send right now: one entry per person. */
export function readRemotePeople(room: Room): RemotePerson[] {
  return [...room.remoteParticipants.values()].map((participant) => {
    const publications = [...participant.trackPublications.values()] as RemoteTrackPublication[];
    const camera = currentCamera(publications.filter((p) => p.source === Track.Source.Camera));
    const playing = publications.flatMap((p) =>
      p.track
        ? [{ sid: p.trackSid, track: p.track, kind: p.kind, source: p.source, off: p.isMuted }]
        : [],
    );
    return {
      identity: participant.identity,
      camera: camera && { sid: camera.trackSid, isMuted: camera.isMuted, track: camera.track },
      screens: playing.filter(
        (p) => p.kind === Track.Kind.Video && p.source !== Track.Source.Camera && !p.off,
      ),
      audio: playing.filter((p) => p.kind === Track.Kind.Audio),
    };
  });
}

/**
 * Plays one track in an element React owns, so the element goes when the track goes. No `autoPlay`:
 * with it, Safari in Low Power Mode covers the video with a play button. `attach()` plays it.
 */
export function TrackVideo({
  track,
  muted,
  fit = "object-cover",
  onPicture,
}: {
  track: Track;
  muted?: boolean;
  fit?: "object-cover" | "object-contain";
  onPicture?: (visible: boolean) => void;
}) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => {
      track.detach(el);
      onPicture?.(false);
    };
  }, [track, onPicture]);
  return (
    <video
      ref={ref}
      playsInline
      muted={muted}
      onLoadedData={() => onPicture?.(true)}
      onEmptied={() => onPicture?.(false)}
      className={`h-full w-full ${fit}`}
    />
  );
}

function TrackAudio({ track }: { track: Track }) {
  const ref = useRef<HTMLAudioElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    track.attach(el);
    return () => void track.detach(el);
  }, [track]);
  return <audio ref={ref} autoPlay />;
}

const TILE_CLASS = "relative aspect-video w-full overflow-hidden rounded-2xl bg-black";

function CameraTile({ person, name }: { person: RemotePerson; name: string }) {
  const { t } = useTranslation();
  const [picture, setPicture] = useState(false);
  const [waited, setWaited] = useState(false);
  useEffect(() => {
    const id = setTimeout(() => setWaited(true), CAMERA_WAIT_MS);
    return () => clearTimeout(id);
  }, []);
  const { camera } = person;
  const state = cameraTileState(camera, waited);
  return (
    <div data-lk-remote-tile="1" className={TILE_CLASS}>
      {camera?.track ? (
        <TrackVideo key={camera.sid} track={camera.track} onPicture={setPicture} />
      ) : null}
      {state === "on" && picture ? null : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-[var(--site-plum)] px-4 text-center">
          {state === "off" ? (
            <VideoOff className="h-7 w-7 text-white/80" strokeWidth={ICON_STROKE} aria-hidden />
          ) : null}
          <p className="max-w-full truncate text-pro-16 font-bold" dir="auto">
            {name}
          </p>
          {state === "unknown" ? null : (
            <p className="text-pro-13 text-white/80">
              {state === "off" ? t("onlineSession.cameraIsOff") : t("common.loading")}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

export function RemotePeopleTiles({
  people,
  otherName,
}: {
  people: RemotePerson[];
  otherName?: string | null;
}) {
  const { t } = useTranslation();
  return people.map((person) => (
    <div key={person.identity} className="space-y-2">
      {person.screens.map((s) => (
        <div key={s.sid} data-lk-remote-tile="1" className={TILE_CLASS}>
          <TrackVideo track={s.track} fit="object-contain" />
        </div>
      ))}
      <CameraTile
        person={person}
        name={otherName?.trim() || t(otherPersonFallbackKey(person.identity))}
      />
      {person.audio.map((a) => (
        <TrackAudio key={a.sid} track={a.track} />
      ))}
    </div>
  ));
}
