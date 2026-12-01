import { useCallback, useEffect, useRef, useState } from "react";
import { Alert, Linking, Platform, View, StyleSheet, Pressable } from "react-native";
import { Mic, MicOff, PhoneOff, ScreenShare, SwitchCamera, Video, VideoOff } from "lucide-react-native";
import {
  AudioSession,
  LiveKitRoom,
  VideoTrack,
  registerGlobals,
  useLocalParticipant,
  useRoomContext,
  useTracks,
} from "@livekit/react-native";
import { ConnectionQuality, Track } from "livekit-client";
import { useTranslation } from "react-i18next";
import { Text } from "./Text";
import { Button } from "./Button";
import { colors, space } from "./theme";
import { reportOnlineSessionAndLeave } from "@/lib/onlineSessionApi";
import {
  cameraButtonLabelKey,
  canOfferScreenShare,
  micButtonLabelKey,
} from "@/lib/onlineSessionUi";

let registered = false;

function SessionVideoTiles({ audioOnly }: { audioOnly: boolean }) {
  const { t } = useTranslation();
  const tracks = useTracks([Track.Source.Camera], { onlySubscribed: false });
  if (audioOnly) {
    return (
      <View style={[styles.centered, { gap: space.sm, padding: space.md }]}>
        <Text weight="bold">{t("onlineSession.audioOnlyBanner")}</Text>
        <Text tone="muted" size="sm">
          {t("onlineSession.audioOnlyHint")}
        </Text>
      </View>
    );
  }
  if (tracks.length === 0) {
    return (
      <View style={styles.centered}>
        <Text tone="muted">{t("onlineSession.waitingForOther")}</Text>
      </View>
    );
  }
  return (
    <View style={styles.grid}>
      {tracks.map((trackRef) => (
        <VideoTrack key={trackRef.publication.trackSid} trackRef={trackRef} style={styles.tile} />
      ))}
    </View>
  );
}

function SessionCallControls({
  bookingId,
  party,
  audioOnly,
  setAudioOnly,
  onLeave,
}: {
  bookingId: string;
  party?: "customer" | "provider";
  audioOnly: boolean;
  setAudioOnly: (v: boolean) => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  const room = useRoomContext();
  const { localParticipant } = useLocalParticipant();
  const [micEnabled, setMicEnabled] = useState(true);
  const [camEnabled, setCamEnabled] = useState(true);
  const [reporting, setReporting] = useState(false);
  const [controlError, setControlError] = useState(false);

  useEffect(() => {
    const onQuality = () => {
      const quality = localParticipant.connectionQuality;
      if (quality === ConnectionQuality.Poor || quality === ConnectionQuality.Lost) {
        setAudioOnly(true);
        localParticipant
          .setCameraEnabled(false)
          .then(() => setCamEnabled(false))
          .catch(() => setControlError(true));
      }
    };
    localParticipant.on("connectionQualityChanged", onQuality);
    return () => {
      localParticipant.off("connectionQualityChanged", onQuality);
    };
  }, [localParticipant, setAudioOnly]);

  const toggleMic = useCallback(async () => {
    const next = !micEnabled;
    try {
      await localParticipant.setMicrophoneEnabled(next);
      setMicEnabled(next);
      setControlError(false);
    } catch {
      setControlError(true);
    }
  }, [localParticipant, micEnabled]);

  const toggleCam = useCallback(async () => {
    const next = !camEnabled;
    try {
      await localParticipant.setCameraEnabled(next);
      setCamEnabled(next);
      setControlError(false);
      if (next) setAudioOnly(false);
    } catch {
      setControlError(true);
    }
  }, [camEnabled, localParticipant, setAudioOnly]);

  const flipCamera = useCallback(async () => {
    const pub = localParticipant.getTrackPublication(Track.Source.Camera);
    const track = pub?.videoTrack as { switchCamera?: () => Promise<void> } | undefined;
    try {
      if (track?.switchCamera) await track.switchCamera();
    } catch {
      setControlError(true);
    }
  }, [localParticipant]);

  const shareScreen = useCallback(() => {
    localParticipant.setScreenShareEnabled(true).catch(() => setControlError(true));
  }, [localParticipant]);

  const reportAndLeave = useCallback(async () => {
    setReporting(true);
    try {
      // The report is best effort: leaving must never hang on it.
      await reportOnlineSessionAndLeave({ bookingId });
    } finally {
      room.disconnect();
      onLeave();
    }
  }, [bookingId, onLeave, room]);

  // Leaving asks first: one stray tap must not throw a child out of a paid lesson (issue 749).
  const confirmLeave = () =>
    Alert.alert(t("onlineSession.leaveTitle"), t("onlineSession.leaveBody"), [
      { text: t("onlineSession.leaveStay"), style: "cancel" },
      { text: t("onlineSession.leaveConfirm"), style: "destructive", onPress: () => room.disconnect() },
    ]);

  const control = (opts: {
    on: boolean;
    label: string;
    Icon: typeof Mic;
    onPress: () => void;
  }) => (
    <Pressable
      key={opts.label}
      style={[styles.controlBtn, !opts.on && styles.controlOff]}
      onPress={opts.onPress}
      accessibilityRole="button"
      accessibilityLabel={opts.label}
      accessibilityState={{ checked: opts.on }}
    >
      <opts.Icon size={22} color={opts.on ? colors.foreground : colors.destructive} />
      <Text size="sm" weight="bold" style={{ textAlign: "center" }}>
        {opts.label}
      </Text>
    </Pressable>
  );

  return (
    <View style={styles.controls}>
      {controlError ? (
        <Text tone="danger" size="sm">
          {t("onlineSession.controlFailed")}
        </Text>
      ) : null}
      <View style={styles.controlRow}>
        {control({
          on: micEnabled,
          label: t(micButtonLabelKey(micEnabled)),
          Icon: micEnabled ? Mic : MicOff,
          onPress: toggleMic,
        })}
        {control({
          on: camEnabled,
          label: t(cameraButtonLabelKey(camEnabled)),
          Icon: camEnabled ? Video : VideoOff,
          onPress: toggleCam,
        })}
        {control({ on: true, label: t("onlineSession.flipCamera"), Icon: SwitchCamera, onPress: flipCamera })}
        {canOfferScreenShare(Platform.OS, party)
          ? control({ on: true, label: t("onlineSession.screenShare"), Icon: ScreenShare, onPress: shareScreen })
          : null}
      </View>
      <Pressable
        style={[styles.leaveBtn]}
        onPress={confirmLeave}
        accessibilityRole="button"
        accessibilityLabel={t("onlineSession.leave")}
      >
        <PhoneOff size={20} color={colors.destructive} />
        <Text weight="bold" tone="danger">
          {t("onlineSession.leave")}
        </Text>
      </Pressable>
      <Pressable
        style={styles.reportLink}
        onPress={reportAndLeave}
        disabled={reporting}
        accessibilityRole="button"
        accessibilityLabel={t("onlineSession.reportAndLeave")}
      >
        <Text size="sm" tone="muted" style={{ textDecorationLine: "underline" }}>
          {t("onlineSession.reportAndLeave")}
        </Text>
      </Pressable>
    </View>
  );
}

type Props = {
  bookingId: string;
  token: string;
  serverUrl: string;
  party?: "customer" | "provider";
  onLeave: () => void;
};

function openAppSettings() {
  if (Platform.OS === "ios") void Linking.openURL("app-settings:");
  else void Linking.openSettings();
}

function SessionErrorPanel({
  kind,
  onRetry,
  onLeave,
}: {
  kind: "media" | "room";
  onRetry: () => void;
  onLeave: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={[styles.centered, { gap: space.md, padding: space.lg }]}>
      <Text weight="bold" style={{ textAlign: "center" }}>
        {kind === "media" ? t("onlineSession.mediaErrorTitle") : t("onlineSession.roomErrorTitle")}
      </Text>
      <Text tone="muted" style={{ textAlign: "center" }}>
        {kind === "media" ? t("onlineSession.mediaErrorBody") : t("onlineSession.roomErrorBody")}
      </Text>
      {kind === "media" ? (
        <Button label={t("onlineSession.openSettings")} variant="secondary" onPress={openAppSettings} />
      ) : null}
      <Button label={t("onlineSession.retry")} onPress={onRetry} />
      <Button label={t("onlineSession.leave")} variant="secondary" onPress={onLeave} />
    </View>
  );
}

export function OnlineSessionRoom({ bookingId, token, serverUrl, party, onLeave }: Props) {
  const { t } = useTranslation();
  const [audioOnly, setAudioOnly] = useState(false);
  const [failure, setFailure] = useState<"media" | "room" | null>(null);
  const [attempt, setAttempt] = useState(0);
  // Tearing the room down to show an error must not count as the user leaving.
  const tearingDown = useRef(false);

  const fail = useCallback((kind: "media" | "room") => {
    tearingDown.current = true;
    setFailure(kind);
  }, []);

  const retry = useCallback(() => {
    setFailure(null);
    setAttempt((n) => n + 1);
  }, []);

  const handleDisconnected = useCallback(() => {
    if (tearingDown.current) return;
    onLeave();
  }, [onLeave]);

  useEffect(() => {
    if (!registered) {
      registerGlobals();
      registered = true;
    }
    AudioSession.startAudioSession();
    return () => {
      AudioSession.stopAudioSession();
    };
  }, []);

  if (failure) {
    return <SessionErrorPanel kind={failure} onRetry={retry} onLeave={onLeave} />;
  }

  return (
    <LiveKitRoom
      key={attempt}
      serverUrl={serverUrl}
      token={token}
      connect
      audio
      video={!audioOnly}
      options={{
        adaptiveStream: true,
        dynacast: true,
        publishDefaults: {
          simulcast: true,
          videoEncoding: { maxBitrate: 900_000, maxFramerate: 30 },
        },
      }}
      onConnected={() => {
        tearingDown.current = false;
      }}
      onDisconnected={handleDisconnected}
      onError={() => fail("room")}
      onMediaDeviceFailure={() => fail("media")}
    >
      <View style={styles.wrap}>
        <Text size="lg" weight="bold">
          {t("onlineSession.title")}
        </Text>
        <SessionVideoTiles audioOnly={audioOnly} />
        <SessionCallControls
          bookingId={bookingId}
          party={party}
          audioOnly={audioOnly}
          setAudioOnly={setAudioOnly}
          onLeave={onLeave}
        />
      </View>
    </LiveKitRoom>
  );
}

const styles = StyleSheet.create({
  wrap: { flex: 1, gap: space.md, paddingVertical: space.md },
  grid: { flex: 1, gap: space.sm },
  tile: {
    flex: 1,
    minHeight: 200,
    borderRadius: 12,
    overflow: "hidden",
    backgroundColor: colors.brandTint,
  },
  centered: { flex: 1, alignItems: "center", justifyContent: "center" },
  controls: { gap: space.sm },
  controlRow: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  controlBtn: {
    flexGrow: 1,
    flexBasis: "22%",
    minWidth: 72,
    minHeight: 64,
    alignItems: "center",
    justifyContent: "center",
    gap: 4,
    paddingHorizontal: space.sm,
    paddingVertical: space.sm,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: colors.border,
  },
  controlOff: { backgroundColor: colors.surface2, borderColor: colors.destructive },
  leaveBtn: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.sm,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.destructive,
  },
  reportLink: { minHeight: 44, alignItems: "center", justifyContent: "center" },
});