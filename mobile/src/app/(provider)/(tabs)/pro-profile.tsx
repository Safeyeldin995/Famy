import { hasAnswer } from "@shared/query/readPolicy";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { proState, profileStateModel } from "@shared/provider/proHomeModel";
import { openLegalPage } from "@/lib/legalLinks";
import { applyDirection, saveLanguage } from "@/lib/i18n";
import { reloadApp } from "@/lib/reloadApp";
import { useMyProvider } from "@/lib/provider/queries";
import { useMyProviderServicesDetailed } from "@/lib/provider/profileQueries";
import { useMyMarketplaceEligibility } from "@/lib/provider/proHomeQueries";
import { useProviderPerformanceStats, useProviderWarnings } from "@/lib/provider/journeyQueries";
import { ProviderPerformanceCard } from "@/ui/provider/ProviderPerformanceCard";
import { signOutWithPushRevoke } from "@/lib/push";
import { Page, QueryState, ActionError } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { customerNumber } from "@/lib/customerFormat";
import { ChevronRow, LockedRow, Pill } from "@/ui/provider/ProHome";
import { LetterAvatar, v5Card } from "@/ui/provider/v5";
import { providerGovernorateLabel } from "@shared/geo/providerResidence";
import { colors, sectionGap, space } from "@/ui/theme";

export default function ProviderProfile() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const providerId = provider?.id as string | undefined;
  const state = proState(provider?.onboarding_status as string | undefined);
  const approved = state === "approved";
  const model = profileStateModel(provider?.onboarding_status as string | undefined, provider?.review_reason_code as string | undefined);
  const servicesQ = useMyProviderServicesDetailed(providerId);
  const eligibilityQ = useMyMarketplaceEligibility(approved ? providerId : undefined);
  const statsQ = useProviderPerformanceStats();
  const warningsQ = useProviderWarnings(providerId);
  const profile = provider?.profile as
    | { full_name?: string; avatar_url?: string; avatar_style?: string | null }
    | undefined;
  const [actionError, setActionError] = useState(false);
  const go = (path: string) => router.push(path as never);
  const lang = i18n.language;

  const switchLanguage = async () => {
    const next = lang === "en" ? "ar" : "en";
    await saveLanguage(next);
    await i18n.changeLanguage(next);
    if (applyDirection(next)) await reloadApp();
  };

  const visible = (eligibilityQ.data ?? []).some((r) => r.is_eligible);
  const status =
    state === "review"
      ? { tone: "wait" as const, label: t("proHome.reviewPill") }
      : model.pillKey
        ? { tone: "wait" as const, label: t(model.pillKey) }
            : hasAnswer(eligibilityQ)
              ? visible
                ? { tone: "ok" as const, label: t("proHome.visibleTitle") }
                : { tone: "wait" as const, label: t("proHome.notVisibleTitle") }
              : null;
  const flaggedStep = model.flaggedHref?.match(/step=(\d)/)?.[1];
  const flaggedSetup = model.flaggedHref?.match(/\/pro\/setup\/([\w-]+)/)?.[1];
  const flaggedRoute = model.flaggedHref?.startsWith("/pro/apply") ? `/pro-apply?step=${flaggedStep ?? 1}` : flaggedSetup === "hours" ? "/schedule" : flaggedSetup ? `/pro-setup/${flaggedSetup}` : "/pro-setup-home";
  const editable = model.editable.length > 0 || !!model.flaggedHref;
  const years =
    provider?.years_experience != null ? customerNumber(Number(provider.years_experience), lang) : "";
  const lockedNote =
    state === "review"
      ? t("proHome.editAfterReview")
      : approved
        ? t("proHome.changeViaSupport")
        : t("proHome.editInApplication");
  const governorateLabel = providerGovernorateLabel(provider, null, lang);
  const dataRows = [
    { key: "areas", label: t("proHome.areasRow"), value: governorateLabel },
    { key: "years", label: t("proHome.yearsRow"), value: years },
    { key: "lives", label: t("proHome.livesInRow"), value: String(provider?.city ?? "") },
  ];

  return (
    <Page
      tab
      title={t("proHome.accountTitle")}
      queries={[p, servicesQ, statsQ, warningsQ]}
      backgroundColor={colors.surface2}
      contentStyle={{ gap: sectionGap }}
    >
      <QueryState query={p}>
        <View style={[v5Card, { flexDirection: "row", alignItems: "center", gap: space.lg }]}>
          <LetterAvatar
            raw={profile?.avatar_url}
            avatarStyle={profile?.avatar_style}
            size={56}
            name={profile?.full_name || t("greetings.there")}
          />
          <View style={{ flex: 1, gap: space.xs }}>
            <Text size="lg" weight="heavy">
              {profile?.full_name || t("greetings.there")}
            </Text>
            {status ? <Pill tone={status.tone}>{status.label}</Pill> : null}
            {state === "review" ? (
              <Text tone="muted" size="sm">
                {t("proHome.profileReviewLine")}
              </Text>
            ) : null}
          </View>
        </View>
      </QueryState>
      {approved && warningsQ.data?.length ? (
        <View nativeID="warnings" style={[v5Card, { backgroundColor: colors.destructiveTint }]}>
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
      {approved && statsQ.data && provider?.is_verified ? <ProviderPerformanceCard stats={statsQ.data} /> : null}
      {editable ? (
        <View style={v5Card}>
          <Text weight="heavy">{t("proHome.canEditNow")}</Text>
          {model.flaggedHref ? (
            <ChevronRow label={t("proHome.complete")} onPress={() => go(flaggedRoute)} />
          ) : null}
          {model.editable.includes("photo") ? <ChevronRow label={t("proHome.photoRow")} onPress={() => go("/pro-profile-edit")} /> : null}
          {model.editable.includes("about") ? <ChevronRow label={t("proHome.aboutRow")} onPress={() => go("/pro-profile-edit")} /> : null}
          {model.editable.includes("hours") ? <ChevronRow testID="pro-row-hours" label={t("proHome.hoursRow")} onPress={() => go("/schedule")} /> : null}
          {approved ? <ChevronRow label={t("proHome.vacationRow")} onPress={() => go("/schedule")} /> : null}
          {model.editable.includes("services") ? <ChevronRow
            testID="pro-row-services"
            label={t("proHome.servicesRow")}
            value={
              servicesQ.data?.length
                ? servicesQ.data.length === 1
                  ? t("proHome.oneService")
                  : customerNumber(servicesQ.data.length, lang)
                : undefined
            }
            onPress={() => go("/pro-services")}
          /> : null}
        </View>
      ) : null}
      <View style={v5Card}>
        <Text weight="heavy">{t("proHome.appData")}</Text>
        {dataRows.map((r) =>
          approved ? (
            <ChevronRow key={r.key} label={r.label} value={r.value} onPress={() => go("/pro-help")} />
          ) : (
            <LockedRow key={r.key} label={r.label} value={r.value} />
          ),
        )}
        {approved ? null : (
          <Text tone="muted" size="sm">
            {lockedNote}
          </Text>
        )}
        {state === "changes" ? (
          <Pressable accessibilityRole="link" accessibilityLabel={t("providerApply.submitted.changesAction")} onPress={() => go(flaggedRoute)} style={{ minHeight: 48, justifyContent: "center" }}>
            <Text tone="brand" weight="heavy">
              {t("providerApply.submitted.changesAction")}
            </Text>
          </Pressable>
        ) : null}
      </View>
      <View style={v5Card}>
        {approved ? (
          <ChevronRow label={t("proReviews.title")} onPress={() => go("/pro-my-reviews")} />
        ) : null}
        <ChevronRow label={t("proHome.docsRow")} onPress={() => go("/pro-documents")} />
        <ChevronRow label={t("proHome.notifRow")} onPress={() => go("/pro-notification-preferences")} />
        {approved ? <ChevronRow label={t("pro.profile.onlineLessonsLink")} onPress={() => go("/pro-online-lessons")} /> : null}
        <ChevronRow label={t("profile.help")} onPress={() => go("/pro-help")} />
        <ChevronRow label={t("ugc.blockedUsersTitle")} onPress={() => go("/pro-blocked-users")} />
        <ChevronRow label={t("profile.terms")} onPress={() => openLegalPage("/terms", i18n.language)} />
        <ChevronRow label={t("profile.privacy")} onPress={() => openLegalPage("/privacy", i18n.language)} />
        <ChevronRow label={t("site.footer.dataDeletion")} onPress={() => openLegalPage("/data-deletion", i18n.language)} />
      </View>
      <ActionError error={actionError} />
      <View style={v5Card}>
        <ChevronRow
          testID="pro-row-language"
          label={t("proHome.languageRow")}
          value={lang === "en" ? t("common.english") : t("common.arabic")}
          onPress={() => void switchLanguage().catch(() => setActionError(true))}
        />
        <ChevronRow label={t("accountDeletion.menuLabel")} onPress={() => go("/pro-delete-account")} />
        <Pressable
          testID="pro-row-signout"
          accessibilityRole="button"
          accessibilityLabel={t("pro.profile.signOut")}
          style={{ minHeight: 56, justifyContent: "center" }}
          onPress={async () => {
            const { error } = await signOutWithPushRevoke();
            if (error) {
              setActionError(true);
              return;
            }
            router.replace("/login");
          }}
        >
          <Text weight="heavy" tone="danger">
            {t("pro.profile.signOut")}
          </Text>
        </Pressable>
      </View>
    </Page>
  );
}

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { ProviderErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
