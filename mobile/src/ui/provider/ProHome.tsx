import { readFailed } from "@shared/query/readPolicy";
import { useState, type ReactNode } from "react";
import { Pressable, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react-native";
import { visibilityModel, type ProState } from "@shared/provider/proHomeModel";
import { proWebPathToNative } from "@/lib/provider/proRoutes";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import {
  changesHomeModel,
  flaggedSetupKeys,
  rejectedReviewSections,
  submissionErrors,
} from "@shared/provider/changesHomeModel";
import { useProviderSubmittable, useReviewRoundStart } from "@/lib/provider/proHomeQueries";
import { useSubmitOnboarding } from "@/lib/provider/onboardingQueries";
import { useMyProviderServices } from "@/lib/provider/queries";
import { useMyTeachingCapabilities } from "@/lib/provider/teachingQueries";
import { onboardingMutationErrorMessage } from "@/lib/provider/onboardingErrors";
import { v5Card } from "./v5";
import { colors, radius, space } from "@/ui/theme";

type Chev = typeof ChevronLeft;
function useChevron(): Chev {
  const { i18n } = useTranslation();
  return i18n.language.startsWith("ar") ? ChevronLeft : ChevronRight;
}

export function Pill({ tone, children }: { tone: "wait" | "ok"; children: ReactNode }) {
  return (
    <View
      style={{
        alignSelf: "flex-start",
        paddingHorizontal: space.md,
        paddingVertical: space.xs,
        borderRadius: radius.pill,
        backgroundColor: tone === "ok" ? colors.successTint : colors.warningTint,
      }}
    >
      <Text
        size="sm"
        weight="bold"
        style={{ color: tone === "ok" ? colors.success : colors.warningText }}
      >
        {children}
      </Text>
    </View>
  );
}

/** A chevron row (>= 56 high): title, optional value, opens a focused page. */
export function ChevronRow({
  label,
  value,
  onPress,
  testID,
}: {
  label: string;
  value?: string;
  onPress: () => void;
  testID?: string;
}) {
  const Chev = useChevron();
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={value ? `${label}: ${value}` : label}
      onPress={onPress}
      style={{ minHeight: 56, flexDirection: "row", alignItems: "center", gap: space.md }}
    >
      <View style={{ flex: 1 }}>
        <Text weight="bold">{label}</Text>
        {value ? (
          <Text tone="muted" size="sm" numberOfLines={1}>
            {value}
          </Text>
        ) : null}
      </View>
      <Chev size={20} color={colors.muted} />
    </Pressable>
  );
}

/** Read-only row: small grey label, dark value, no chevron, no input. */
export function LockedRow({ label, value }: { label: string; value: string }) {
  return (
    <View
      style={{ minHeight: 56, justifyContent: "center" }}
      accessible
      accessibilityLabel={`${label}: ${value}`}
    >
      <Text tone="muted" size="sm">
        {label}
      </Text>
      <Text weight="bold">{value || "-"}</Text>
    </View>
  );
}

/** Under review: one status block, nothing locked as a task, optional card, help row. */
export function ReviewBlock({
  provider,
  hoursMissing,
}: {
  provider: Record<string, unknown>;
  hoursMissing: boolean;
}) {
  const { t } = useTranslation();
  const profile = provider.profile as { avatar_url?: string | null } | undefined;
  const steps = ["trackSent", "trackReview", "trackStart"] as const;
  const optional = hoursMissing
    ? { body: t("proHome.prepareHours"), btn: t("proHome.hours.btn"), to: "/schedule" }
    : !profile?.avatar_url
      ? {
          body: t("proHome.preparePhoto"),
          btn: t("proHome.preparePhotoBtn"),
          to: "/pro-profile-edit",
        }
      : null;
  return (
    <View style={{ gap: space.lg }} testID="pro-home-review">
      <View style={v5Card} accessibilityRole="summary">
        <Pill tone="wait">{t("proHome.reviewPill")}</Pill>
        <Text size="title" weight="heavy" accessibilityRole="header">
          {t("proHome.reviewTitle")}
        </Text>
        <Text>{t("proHome.reviewBody")}</Text>
        <Text weight="bold" tone="success">
          {t("proHome.nothingNow")}
        </Text>
        <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.sm }}>
          {steps.map((s, i) => (
            <View key={s} style={{ flex: 1, gap: space.xs }}>
              <View
                style={{
                  height: 6,
                  borderRadius: 3,
                  backgroundColor: i <= 1 ? colors.brand : colors.surface2,
                }}
              />
              <Text
                size="sm"
                weight={i === 1 ? "heavy" : "regular"}
                tone={i === 1 ? undefined : "muted"}
              >
                {t(`proHome.${s}`)}
              </Text>
            </View>
          ))}
        </View>
      </View>
      {optional ? (
        <View style={v5Card}>
          <Pill tone="wait">{t("proHome.optionalPill")}</Pill>
          <Text weight="heavy">{t("proHome.prepareTitle")}</Text>
          <Text tone="muted">{optional.body}</Text>
          <Button
            variant="secondary"
            label={optional.btn}
            onPress={() => router.push(optional.to as never)}
          />
        </View>
      ) : null}
      <View style={v5Card}>
        <ChevronRow
          label={t("proHome.helpTitle")}
          value={t("proHome.helpBody")}
          onPress={() => router.push("/pro-help")}
        />
      </View>
    </View>
  );
}

/** Home for applicants and suspended accounts (draft is redirected to the application by the gate). */
export function ProStateHome({
  state,
  provider,
  hoursMissing,
}: {
  state: Exclude<ProState, "approved" | "draft">;
  provider: Record<string, unknown>;
  hoursMissing: boolean;
}) {
  const { t } = useTranslation();
  if (state === "review") return <ReviewBlock provider={provider} hoursMissing={hoursMissing} />;
  if (state === "changes") return <ChangesBlock provider={provider} />;
  const rejected = state === "rejected";
  return (
    <View style={v5Card} testID={rejected ? "pro-home-rejected" : "pro-home-suspended"}>
      <Text size="title" weight="heavy" accessibilityRole="header">
        {t(rejected ? "proHome.rejectedTitle" : "proHome.suspendedTitle")}
      </Text>
      <Text>{t(rejected ? "proHome.rejectedBody" : "proHome.suspendedBody")}</Text>
      {provider.review_reason_public ? (
        <Text tone="muted">{String(provider.review_reason_public)}</Text>
      ) : null}
      <Button label={t("proHome.contactSupport")} onPress={() => router.push("/pro-help")} />
    </View>
  );
}

type Model = ReturnType<typeof visibilityModel>;

/** Approved: one status block. Visible = one green line; hidden = grouped reasons, chips once, one action each. */
export function VisibilityBlock({ model, hasRequest }: { model: Model; hasRequest: boolean }) {
  const { t } = useTranslation();
  const Chev = useChevron();
  if (model.visible)
    return (
      <View style={{ gap: space.lg }} accessibilityRole="summary" testID="pro-home-visible">
        <View>
          <Text weight="heavy" tone="success" size="lg">
            {t(model.headlineKey ?? "proHome.visibleTitle")}
          </Text>
          <Text tone="muted" size="sm">
            {t("proHome.visibleCount", { count: model.visibleCount })}
          </Text>
          {!model.groups.length && !hasRequest ? (
            <Text weight="bold" tone="success">
              {t("proHome.nothingNow")}
            </Text>
          ) : null}
        </View>
        {model.groups.length ? (
          <View style={v5Card}>
            {model.groups.map((g) => (
              <View key={g.id} style={{ gap: space.xs, paddingTop: space.sm }}>
                <Text weight="bold">{t(g.titleKey)}</Text>
                {g.bodyKey ? (
                  <Text tone="muted" size="sm">
                    {t(g.bodyKey)}
                  </Text>
                ) : null}
                {g.inReview ? <Pill tone="wait">{t("proHome.inReview")}</Pill> : null}
                {g.services.length ? (
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
                    {g.services.map((s) => (
                      <View
                        key={s}
                        style={{
                          backgroundColor: colors.surface2,
                          borderRadius: radius.pill,
                          paddingHorizontal: space.md,
                          paddingVertical: space.xs,
                        }}
                      >
                        <Text size="sm" weight="bold">
                          {s}
                        </Text>
                      </View>
                    ))}
                  </View>
                ) : null}
                {g.button ? (
                  g.primary && !hasRequest ? (
                    <Button
                      label={t(g.button.labelKey)}
                      onPress={() => router.push(proWebPathToNative(g.button!.to) as never)}
                    />
                  ) : (
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel={t(g.button.labelKey)}
                      onPress={() => router.push(proWebPathToNative(g.button!.to) as never)}
                      style={{
                        minHeight: 48,
                        flexDirection: "row",
                        alignItems: "center",
                        justifyContent: "space-between",
                      }}
                    >
                      <Text weight="heavy" tone="brand">
                        {t(g.button.labelKey)}
                      </Text>
                      <Chev size={20} color={colors.muted} />
                    </Pressable>
                  )
                ) : null}
              </View>
            ))}
          </View>
        ) : null}
      </View>
    );
  return (
    <View style={v5Card} accessibilityRole="summary" testID="pro-home-hidden">
      <Text weight="heavy" size="lg" accessibilityRole="header">
        {t(
          model.groups.some((g) => g.id === "vacation")
            ? "proHome.vacationTitle"
            : "proHome.notVisibleTitle",
        )}
      </Text>
      {model.groups.length === 0 ? <Text>{t("proHome.reviewingServices")}</Text> : null}
      {model.groups.map((g) => (
        <View key={g.id} style={{ gap: space.xs, paddingTop: space.sm }}>
          <Text weight="bold">{t(g.titleKey)}</Text>
          {g.bodyKey ? (
            <Text tone="muted" size="sm">
              {t(g.bodyKey)}
            </Text>
          ) : null}
          {g.inReview ? <Pill tone="wait">{t("proHome.inReview")}</Pill> : null}
          {g.services.length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {g.services.map((s) => (
                <View
                  key={s}
                  style={{
                    backgroundColor: colors.surface2,
                    borderRadius: radius.pill,
                    paddingHorizontal: space.md,
                    paddingVertical: space.xs,
                  }}
                >
                  <Text size="sm" weight="bold">
                    {s}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}
          {g.button ? (
            g.primary && !hasRequest ? (
              <Button
                label={t(g.button.labelKey)}
                onPress={() => router.push(proWebPathToNative(g.button!.to) as never)}
              />
            ) : (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(g.button.labelKey)}
                onPress={() => router.push(proWebPathToNative(g.button!.to) as never)}
                style={{
                  minHeight: 48,
                  flexDirection: "row",
                  alignItems: "center",
                  justifyContent: "space-between",
                }}
              >
                <Text weight="heavy" tone="brand">
                  {t(g.button.labelKey)}
                </Text>
                <Chev size={20} color={colors.muted} />
              </Pressable>
            )
          ) : null}
        </View>
      ))}
    </View>
  );
}

const EMPTY_DATA = {
  hours: true,
  photo: true,
  about: true,
  personal: true,
  reference: true,
  babysitting: true,
  needsBabysitting: false,
  elderCare: true,
  needsElderCare: false,
  subjects: true,
  needsSubjects: false,
};

/** Needs changes: Famy's reason, only the flagged parts, each opens its exact apply step. */
export function ChangesBlock({ provider }: { provider: Record<string, unknown> }) {
  const { t } = useTranslation();
  const q = useProviderSubmittable(provider.id as string | undefined, true);
  const submit = useSubmitOnboarding();
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [failed, setFailed] = useState<string | null>(null);
  const services = useMyProviderServices(provider.id as string | undefined);
  const teaching = useMyTeachingCapabilities(provider.id as string | undefined);
  const roundStart = useReviewRoundStart(provider.id as string | undefined);
  // review_reason_code keeps the first section «اطلب تعديل» named; services and
  // subject groups rejected in this review round name the other steps to fix.
  const reasonCodes = [
    typeof provider.review_reason_code === "string" ? provider.review_reason_code : null,
    ...rejectedReviewSections({
      services: services.data,
      teaching: teaching.data,
      roundStart: roundStart.data,
    }),
  ];
  const model = changesHomeModel(EMPTY_DATA, q.data, errors, reasonCodes);
  const flagged = model.applicationItems.filter((i) => i.highlighted);
  const setupKeys = flaggedSetupKeys(reasonCodes);
  const items = flagged.length ? flagged : setupKeys.length ? [] : model.applicationItems;
  const reason = provider.review_reason_public
    ? String(provider.review_reason_public)
    : t("providerChanges.reasonFallback");
  return (
    <View style={{ gap: space.lg }} testID="pro-home-changes">
      <View style={v5Card}>
        <Pill tone="wait">{t("proHome.reviewPill")}</Pill>
        <Text size="title" weight="heavy" accessibilityRole="header">
          {t("providerApply.submitted.changesTitle")}
        </Text>
        <Text>{reason}</Text>
      </View>
      <View style={v5Card}>
        {readFailed(q) ? (
          <>
            <Text>{t("proHome.loadError")}</Text>
            <Button
              variant="secondary"
              label={t("common.retry")}
              onPress={() => void q.refetch()}
            />
          </>
        ) : q.isLoading ? null : (
          <>
            {items.map((i) => (
              <ChevronRow
                key={i.key}
                testID={`pro-fix-${i.key}`}
                label={t(`providerChanges.${i.key}`)}
                value={`${t("proHome.complete")} · ${t(i.highlighted ? "providerChanges.fixRow" : "providerChanges.editRow")}`}
                onPress={() => router.push(`/pro-apply?step=${i.step}` as never)}
              />
            ))}
            {setupKeys.map((key) => (
              <ChevronRow
                key={key}
                testID={`pro-fix-${key}`}
                label={t(key === "hours" ? "providerSetup.titles.hours" : `providerApply.${key}`)}
                value={`${t("proHome.complete")} · ${t("providerChanges.fixRow")}`}
                onPress={() =>
                  router.push((key === "hours" ? "/schedule" : `/pro-setup/${key}`) as never)
                }
              />
            ))}
          </>
        )}
      </View>
      {failed ? <Text tone="danger">{failed}</Text> : null}
      <Button
        testID="pro-resubmit"
        label={t("providerChanges.resubmit")}
        disabled={!model.canSubmit}
        loading={submit.isPending}
        onPress={() => {
          setFailed(null);
          submit.mutate(undefined, {
            onError: (e) => {
              setErrors(submissionErrors(e));
              setFailed(onboardingMutationErrorMessage(t, e));
            },
          });
        }}
      />
    </View>
  );
}
