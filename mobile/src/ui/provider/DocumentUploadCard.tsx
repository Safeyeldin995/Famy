import { useState } from "react";
import { Linking, Modal, Platform, Pressable, StyleSheet, View } from "react-native";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { useTranslation } from "react-i18next";
import type { PickedFile } from "@/lib/provider/documentUpload";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { useAfterModalCloses } from "@/ui/useAfterModalCloses";
import { colors, radius, space } from "@/ui/theme";
import { Check, FileText, IdCard, Plus } from "lucide-react-native";
import { proCard } from "./cards";

type Source = "camera" | "photos" | "file";

/**
 * iOS can refuse a picker without telling the app. After this long the button works again; an open
 * picker covers it, so nobody sees that, and a later answer still uploads.
 */
const NO_ANSWER_MS = 10_000;

export function DocumentUploadCard({
  title,
  statusLabel,
  rejectedReason,
  captured,
  disabled,
  onPick,
  compact = false,
  tile,
  testID,
}: {
  title: string;
  statusLabel: string;
  rejectedReason?: string | null;
  captured: boolean;
  disabled?: boolean;
  onPick: (file: PickedFile) => Promise<void>;
  compact?: boolean;
  /** Apply flow: a tile, then «التقط بالكاميرا» (first) and «اختر من الصور» under it, no sheet. */
  tile?: { hint: string; doneHint: string };
  testID?: string;
}) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [cameraDenied, setCameraDenied] = useState(false);
  const [chooser, setChooser] = useState(false);
  const { openNext, onDismiss } = useAfterModalCloses();

  // «صور دلوقتي» first: the ID is in her hand, not in the gallery.
  const pick = async (source: Source) => {
    if (disabled || busy) return;
    const ios = Platform.OS === "ios";
    let release: ReturnType<typeof setTimeout> | undefined;
    setError("");
    setCameraDenied(false);
    setBusy(true);
    try {
      // Let the sheet finish closing. On iPhone the picker is opened when it has (openNext).
      if (!ios) await new Promise((resolve) => setTimeout(resolve, 350));
      let asset: PickedFile | null = null;
      if (source === "camera") {
        const permission = await ImagePicker.requestCameraPermissionsAsync();
        if (!permission.granted) {
          setCameraDenied(true);
          return;
        }
      }
      if (ios) release = setTimeout(() => setBusy(false), NO_ANSWER_MS);
      if (source === "camera") {
        const result = await ImagePicker.launchCameraAsync({
          mediaTypes: ["images"],
          quality: 0.85,
        });
        if (!result.canceled && result.assets[0]) {
          const a = result.assets[0];
          asset = {
            uri: a.uri,
            mimeType: a.mimeType ?? "image/jpeg",
            fileName: a.fileName ?? `document-${Date.now()}.jpg`,
            fileSize: a.fileSize,
          };
        }
      } else if (source === "file") {
        const result = await DocumentPicker.getDocumentAsync({
          type: ["application/pdf", "image/jpeg", "image/png"],
          copyToCacheDirectory: true,
        });
        if (!result.canceled && result.assets[0]) {
          const a = result.assets[0];
          asset = {
            uri: a.uri,
            mimeType: a.mimeType,
            fileName: a.name,
            fileSize: a.size,
          };
        }
      } else {
        const result = await ImagePicker.launchImageLibraryAsync({
          mediaTypes: ["images"],
          quality: 0.85,
        });
        if (!result.canceled && result.assets[0]) {
          const a = result.assets[0];
          asset = {
            uri: a.uri,
            mimeType: a.mimeType ?? "image/jpeg",
            fileName: a.fileName,
            fileSize: a.fileSize,
          };
        }
      }
      clearTimeout(release);
      if (asset) {
        setBusy(true);
        await onPick(asset);
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === "file_too_large") setError(t("mobilePro.fileTooLarge"));
      else if (msg === "invalid_file_type") setError(t("mobilePro.invalidFileType"));
      else setError(t("common.somethingWentWrong"));
    } finally {
      clearTimeout(release);
      setBusy(false);
    }
  };
  const choose = (source: Source) => {
    setChooser(false);
    openNext(() => void pick(source));
  };

  const deniedNote = cameraDenied ? (
    <View style={{ gap: space.xs }}>
      <Text tone="danger" size="sm">
        {t("providerDocuments.cameraDenied")}
      </Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("providerDocuments.openSettings")}
        onPress={() => void Linking.openSettings().catch(() => undefined)}
        style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
      >
        <Text tone="brand" weight="bold" size="sm">
          {t("providerDocuments.openSettings")}
        </Text>
      </Pressable>
    </View>
  ) : null;

  const chooserSheet = (
    <Modal
      visible={chooser}
      transparent
      animationType="slide"
      onRequestClose={() => setChooser(false)}
      onDismiss={onDismiss}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("providerDocuments.back")}
        style={styles.backdrop}
        onPress={() => setChooser(false)}
      />
      <View style={styles.sheet} accessibilityViewIsModal>
        <Text size="lg" weight="heavy">
          {t("providerDocuments.chooseHow")}
        </Text>
        <Button label={t("providerDocuments.takePhoto")} onPress={() => choose("camera")} />
        <Text tone="muted" size="sm">
          {t("providerDocuments.cameraWhy")}
        </Text>
        <Button
          variant="secondary"
          label={t("providerDocuments.chooseFromPhotos")}
          onPress={() => choose("photos")}
        />
        <Button
          variant="secondary"
          label={t("providerDocuments.uploadPdf")}
          onPress={() => choose("file")}
        />
        <Button
          variant="ghost"
          label={t("providerDocuments.back")}
          onPress={() => setChooser(false)}
        />
      </View>
    </Modal>
  );

  if (tile) {
    return (
      <View style={{ gap: space.sm }}>
        <View
          testID={testID}
          accessible
          accessibilityLabel={`${title}. ${captured ? tile.doneHint : tile.hint}`}
          style={{
            minHeight: 76,
            borderRadius: radius.lg,
            padding: space.md,
            flexDirection: "row",
            alignItems: "center",
            gap: space.md,
            borderWidth: captured ? 1 : 1.5,
            borderStyle: captured ? "solid" : "dashed",
            borderColor: captured ? colors.success : colors.border,
            backgroundColor: captured ? colors.successTint : colors.surface,
          }}
        >
          <View
            style={{
              width: 44,
              height: 44,
              borderRadius: 13,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: captured ? colors.surface : colors.brandTint,
            }}
          >
            {captured ? (
              <Check size={22} color={colors.success} />
            ) : (
              <Plus size={22} color={colors.brand} />
            )}
          </View>
          <View style={{ flex: 1 }}>
            <Text weight="bold">{title}</Text>
            <Text size="sm" tone="muted">
              {captured ? tile.doneHint : tile.hint}
            </Text>
          </View>
        </View>
        <View style={{ flexDirection: "row", gap: space.sm }}>
          <Button
            testID={testID ? `${testID}-camera` : undefined}
            variant="secondary"
            loading={busy}
            disabled={disabled}
            style={{ flex: 1 }}
            label={t("providerDocuments.takePhoto")}
            onPress={() => void pick("camera")}
          />
          <Button
            testID={testID ? `${testID}-photos` : undefined}
            variant="secondary"
            disabled={disabled || busy}
            style={{ flex: 1 }}
            label={t("providerDocuments.chooseFromPhotos")}
            onPress={() => void pick("photos")}
          />
        </View>
        {error ? (
          <Text tone="danger" size="sm">
            {error}
          </Text>
        ) : null}
        {cameraDenied ? (
          <View style={{ gap: space.xs }}>
            <Text tone="danger" size="sm">
              {t("providerDocuments.cameraDenied")}
            </Text>
            <Text size="sm" tone="muted">
              {t("providerDocuments.cameraWhy")}
            </Text>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("providerDocuments.openSettings")}
              onPress={() => void Linking.openSettings().catch(() => undefined)}
              style={{ minHeight: 44, justifyContent: "center", alignSelf: "flex-start" }}
            >
              <Text tone="brand" weight="bold" size="sm">
                {t("providerDocuments.openSettings")}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>
    );
  }

  if (compact) {
    const approved = statusLabel === t("providerDocuments.approved");
    const pending = statusLabel === t("providerDocuments.pending");
    return (
      <View style={{ gap: space.sm }}>
        <View
          style={{
            minHeight: 76,
            borderRadius: radius.lg,
            padding: space.md,
            flexDirection: "row",
            alignItems: "center",
            gap: space.md,
            backgroundColor: approved || pending ? colors.successTint : colors.surface,
          }}
        >
          <View
            style={{
              width: 52,
              height: 48,
              borderRadius: 10,
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: colors.surface2,
            }}
          >
            {title.includes(t("providerDocuments.certificate")) ? (
              <FileText size={22} color={colors.muted} />
            ) : (
              <IdCard size={24} color={colors.muted} />
            )}
          </View>
          <View style={{ flex: 1, gap: space.xs }}>
            <Text weight="bold" size="sm">
              {title}
            </Text>
            <Text size="xs" tone={approved ? "success" : pending ? "muted" : "danger"}>
              {statusLabel}
            </Text>
          </View>
          {!disabled ? (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t(
                captured ? "providerDocuments.replace" : "providerDocuments.upload",
              )}
              onPress={() => setChooser(true)}
              style={{ minHeight: 44, minWidth: 44, justifyContent: "center" }}
            >
              <Text tone="brand" weight="bold" size="xs">
                {t(captured ? "providerDocuments.replace" : "providerDocuments.upload")}
              </Text>
            </Pressable>
          ) : null}
        </View>
        {rejectedReason ? (
          <Text tone="danger" size="sm">
            {rejectedReason}
          </Text>
        ) : null}
        {error ? (
          <Text tone="danger" size="sm">
            {error}
          </Text>
        ) : null}
        {deniedNote}
        {chooserSheet}
      </View>
    );
  }
  return (
    <View style={proCard.card}>
      <Text weight="heavy">{title}</Text>
      <Text tone="muted" size="sm">
        {statusLabel}
      </Text>
      {rejectedReason ? (
        <Text tone="danger" size="sm">
          {rejectedReason}
        </Text>
      ) : null}
      {error ? (
        <Text tone="danger" size="sm">
          {error}
        </Text>
      ) : null}
      {deniedNote}
      <Button
        variant="secondary"
        loading={busy}
        disabled={disabled}
        label={t(captured ? "providerDocuments.replace" : "providerDocuments.upload")}
        onPress={() => setChooser(true)}
      />
      {chooserSheet}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.35)" },
  sheet: {
    backgroundColor: colors.surface,
    borderTopStartRadius: radius.sheet,
    borderTopEndRadius: radius.sheet,
    padding: space.lg,
    paddingBottom: space.xl,
    gap: space.md,
  },
});
