import { useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  AVATAR_STYLES,
  avatarInitial,
  normalizeAvatarStyle,
  type AvatarStyle,
} from "@shared/avatar/avatarStyle";
import { useUpdateAvatarStyle } from "@/lib/queries";
import { AvatarArt } from "./AvatarArt";
import { Text } from "./Text";
import { useToast } from "./Toast";
import { colors, radius, selectionControl, shadow, space } from "./theme";

const PREVIEW = 56;

/**
 * «صورة الحساب»: the picture shown when the user has no photo. Saves at once
 * (optimistic) and confirms with a toast. A photo, when there is one, is shown first.
 */
export function AvatarStyleSetting({
  value,
  name,
  hasPhoto,
}: {
  /** Current `profiles.avatar_style`. */
  value: string | null | undefined;
  /** The user's name, for the first-letter preview. */
  name: string;
  hasPhoto: boolean;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const save = useUpdateAvatarStyle();
  const [failed, setFailed] = useState(false);
  const selected = normalizeAvatarStyle(value);
  const letter = avatarInitial(name) || avatarInitial(t("profile.famioUser"));

  const choose = (style: AvatarStyle) => {
    if (style === selected || save.isPending) return;
    setFailed(false);
    save.mutate(style, {
      onSuccess: () => toast.show(t("avatarStyle.saved")),
      onError: () => setFailed(true),
    });
  };

  return (
    <View
      testID="avatar-style-setting"
      style={{
        padding: space.lg,
        gap: space.md,
        borderRadius: radius.card,
        backgroundColor: colors.surface,
        ...shadow.card,
      }}
    >
      <View style={{ gap: space.xs }}>
        <Text weight="heavy" accessibilityRole="header">
          {t("avatarStyle.title")}
        </Text>
        <Text size="caption" tone="muted">
          {t("avatarStyle.hint")}
        </Text>
      </View>
      <View accessibilityRole="radiogroup" style={{ flexDirection: "row", gap: space.sm }}>
        {AVATAR_STYLES.map((style) => {
          const active = style === selected;
          return (
            <Pressable
              key={style}
              testID={`avatar-style-${style}`}
              accessibilityRole="radio"
              accessibilityLabel={t(`avatarStyle.${style}`)}
              accessibilityState={{ checked: active, disabled: save.isPending }}
              onPress={() => choose(style)}
              style={[
                active ? selectionControl.selected : selectionControl.unselected,
                {
                  flex: 1,
                  minHeight: 44,
                  alignItems: "center",
                  gap: space.sm,
                  paddingVertical: space.md,
                  paddingHorizontal: space.xs,
                  borderRadius: radius.lg,
                },
              ]}
            >
              <View
                style={{
                  width: PREVIEW,
                  height: PREVIEW,
                  borderRadius: PREVIEW / 2,
                  overflow: "hidden",
                  alignItems: "center",
                  justifyContent: "center",
                  backgroundColor: colors.surface2,
                }}
              >
                {style === "initial" ? (
                  <Text size="h2" weight="bold">
                    {letter}
                  </Text>
                ) : (
                  <AvatarArt kind={style} size={PREVIEW} />
                )}
              </View>
              <Text
                size="label"
                weight="bold"
                style={{ color: active ? colors.brandText : colors.foreground }}
              >
                {t(`avatarStyle.${style}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {hasPhoto ? (
        <Text size="caption" tone="muted" testID="avatar-style-photo-note">
          {t("avatarStyle.photoFirst")}
        </Text>
      ) : null}
      {failed ? (
        <Text size="caption" tone="danger" accessibilityRole="alert">
          {t("avatarStyle.saveFailed")}
        </Text>
      ) : null}
    </View>
  );
}
