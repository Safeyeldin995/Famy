import { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { Avatar } from "@/ui/ProviderCard";
import { Camera, Globe, LogOut, ShieldCheck } from "lucide-react-native";
import { reloadAppAsync } from "expo";
import { applyDirection, saveLanguage } from "@/lib/i18n";
import { useMyProvider, useMyProviderServices } from "@/lib/provider/queries";
import { useProviderPerformanceStats, useProviderWarnings } from "@/lib/provider/journeyQueries";
import { ProviderPerformanceCard } from "@/ui/provider/ProviderPerformanceCard";
import { signOutWithPushRevoke } from "@/lib/push";
import { localized } from "@/lib/presentation";
import { Page, QueryState, Row, ActionError } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { customerNumber } from "@/lib/customerFormat";
import { colors, radius, sectionGap, shadow, space } from "@/ui/theme";
import { TutorTeachingDataBanner } from "@/ui/provider/TutorTeachingDataBanner";
import { AvatarStyleSetting } from "@/ui/AvatarStyleSetting";

const v4Card = {
  borderRadius: radius.card,
  backgroundColor: colors.surface,
  padding: space.md,
  gap: space.sm,
  ...shadow.card,
};

export default function ProviderProfile() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const servicesQ = useMyProviderServices(provider?.id as string | undefined);
  const statsQ = useProviderPerformanceStats();
  const warningsQ = useProviderWarnings(provider?.id as string | undefined);
  const profile = provider?.profile as
    | { full_name?: string; phone?: string; avatar_url?: string; avatar_style?: string | null }
    | undefined;
  const [actionError, setActionError] = useState(false);

  const switchLanguage = async () => {
    const next = i18n.language === "en" ? "ar" : "en";
    await saveLanguage(next);
    await i18n.changeLanguage(next);
    if (applyDirection(next)) await reloadAppAsync();
  };

  return (
    <Page
      tab
      title={t("pro.nav.profile")}
      queries={[p, servicesQ, statsQ, warningsQ]}
      contentStyle={{ gap: sectionGap }}
    >
      <QueryState query={p}>
        <View
          style={[
            v4Card,
            {
              padding: space.xl,
              flexDirection: "row",
              alignItems: "center",
              gap: space.lg,
            },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("pro.profile.changePhoto")}
            onPress={() => router.push("/pro-profile-edit")}
            style={{
              width: 64,
              height: 64,
              borderRadius: 32,
              backgroundColor: colors.brandTint,
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Avatar
              raw={profile?.avatar_url}
              avatarStyle={profile?.avatar_style}
              size={64}
              round
              name={profile?.full_name || t("greetings.there")}
            />
            <View
              style={{
                position: "absolute",
                bottom: 0,
                end: 0,
                width: 24,
                height: 24,
                borderRadius: 12,
                backgroundColor: colors.brand,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Camera size={14} color={colors.brandForeground} />
            </View>
          </Pressable>
          <View style={{ flex: 1, gap: space.sm }}>
            <Text size="lg" weight="heavy">
              {profile?.full_name || t("greetings.there")}
            </Text>
            <View
              style={{
                alignSelf: "flex-start",
                flexDirection: "row",
                alignItems: "center",
                gap: space.xs,
                backgroundColor: provider?.is_verified ? colors.successTint : colors.surface2,
                paddingHorizontal: space.md,
                paddingVertical: space.xs,
                borderRadius: 999,
              }}
            >
              <ShieldCheck
                size={14}
                color={provider?.is_verified ? colors.success : colors.muted}
              />
              <Text size="xs" tone={provider?.is_verified ? "success" : "muted"}>
                {t(
                  provider?.is_verified
                    ? "pro.profile.verified"
                    : "pro.profile.verificationPending",
                )}
              </Text>
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={t("pro.profile.changePhoto")}
              onPress={() => router.push("/pro-profile-edit")}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text tone="brand" size="xs" weight="bold">
                {t("pro.profile.changePhoto")}
              </Text>
            </Pressable>
          </View>
        </View>
      </QueryState>
      {provider ? (
        <AvatarStyleSetting
          value={profile?.avatar_style}
          name={profile?.full_name || t("greetings.there")}
          hasPhoto={!!profile?.avatar_url}
        />
      ) : null}
      {warningsQ.data?.length ? (
        <View nativeID="warnings" style={[v4Card, { backgroundColor: colors.destructiveTint }]}>
          <Text weight="heavy" style={{ color: colors.destructive }}>
            {t("proWarnings.title")}
          </Text>
          {warningsQ.data.map((w) => (
            <Text key={w.id} size="sm">
              {w.reason}
            </Text>
          ))}
        </View>
      ) : null}
      {statsQ.data && provider?.is_verified ? (
        <ProviderPerformanceCard stats={statsQ.data} />
      ) : null}
      <Row label={t("proReviews.title")} onPress={() => router.push("/pro-my-reviews")} />
      <Row label={t("scheduleUi.hours")} onPress={() => router.push("/schedule")} />
      <Row
        label={t("pro.profile.onlineLessonsLink")}
        onPress={() => router.push("/pro-online-lessons")}
      />
      <Text weight="bold" tone="muted" size="sm">
        {t("pro.profile.about")}
      </Text>
      <View style={v4Card}>
        <Text weight="bold" size="sm">
          {t("pro.profile.bioAr")}
        </Text>
        <Text
          style={{
            backgroundColor: colors.surface2,
            borderRadius: radius.card,
            padding: space.lg,
            minHeight: 72,
          }}
        >
          {String((i18n.language.startsWith("ar") ? provider?.bio_ar : provider?.bio_en) || "")}
        </Text>
        {provider?.years_experience != null ? (
          <Text tone="muted" size="sm">
            {t("pro.profile.yearsExperience")}:{" "}
            {customerNumber(Number(provider.years_experience), i18n.language)}
          </Text>
        ) : null}
        {provider?.city ? (
          <Text tone="muted" size="sm">
            {String(provider.city)}
          </Text>
        ) : null}
      </View>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text weight="bold" tone="muted">
          {t("mobile.servicesPrices")}
        </Text>
        {provider?.onboarding_status === "APPROVED" ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("pro.serviceRequest.addServiceLink")}
            onPress={() => router.push("/pro-profile-edit")}
            style={{ minHeight: 44, justifyContent: "center", paddingHorizontal: space.sm }}
          >
            <Text weight="bold" tone="brand" size="sm">
              {t("pro.serviceRequest.addServiceLink")}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <TutorTeachingDataBanner />
      <QueryState query={servicesQ} empty={!servicesQ.data?.length} emptyKey="mobile.empty">
        {servicesQ.data?.map((row) => {
          const service = row.service as { name_ar?: string; name_en?: string } | null;
          return (
            <View key={row.service_id} style={v4Card}>
              <Text weight="bold">{localized(service, i18n.language)}</Text>
            </View>
          );
        })}
      </QueryState>
      <Row label={t("pro.profile.title")} onPress={() => router.push("/pro-profile-edit")} />
      <Row label={t("providerDocuments.title")} onPress={() => router.push("/pro-documents")} />
      <Row label={t("nav.messages")} onPress={() => router.push("/pro-messages")} />
      <Row label={t("common.notifications")} onPress={() => router.push("/pro-notifications")} />
      <Row
        label={t("mobilePro.notificationPrefs")}
        onPress={() => router.push("/pro-notification-preferences")}
      />
      <Row label={t("ugc.blockedUsersTitle")} onPress={() => router.push("/pro-blocked-users")} />
      <Row label={t("profile.help")} onPress={() => router.push("/pro-help")} />
      <Row
        label={t("profile.terms")}
        onPress={() => router.push({ pathname: "/content/[key]", params: { key: "terms" } })}
      />
      <Row
        label={t("profile.privacy")}
        onPress={() => router.push({ pathname: "/content/[key]", params: { key: "privacy" } })}
      />
      <ActionError error={actionError} />
      <View style={{ gap: space.md, marginTop: space.lg }}>
        <Button
          variant="secondary"
          label={`${t("profile.language")}: ${i18n.language === "en" ? t("common.english") : t("common.arabic")}`}
          icon={<Globe size={18} color={colors.foreground} />}
          onPress={() => void switchLanguage().catch(() => setActionError(true))}
        />
        <Button
          variant="secondary"
          label={t("accountDeletion.menuLabel")}
          onPress={() => router.push("/pro-delete-account")}
        />
        <Button
          variant="secondary"
          label={t("pro.profile.signOut")}
          icon={<LogOut size={18} color={colors.destructive} />}
          onPress={async () => {
            const { error } = await signOutWithPushRevoke();
            if (error) {
              setActionError(true);
              return;
            }
            router.replace("/login");
          }}
        />
      </View>
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
