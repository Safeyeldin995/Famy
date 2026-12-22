import { View } from "react-native";
import { colors, space } from "@/ui/theme";
import { useTranslation } from "react-i18next";
import {
  canUploadDocument,
  onboardingEditable,
  useSecureUploadDocument,
  type OnboardingStatus,
} from "@/lib/provider/onboardingQueries";
import { useProviderDocuments } from "@/lib/provider/profileQueries";
import { useMyProvider } from "@/lib/provider/queries";
import { DocumentUploadCard } from "@/ui/provider/DocumentUploadCard";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { ProviderAccountMenu } from "@/ui/provider/ProviderAccountMenu";
import { Page, QueryState } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { proCard } from "@/ui/provider/cards";

const REQUIRED: Array<"id_card_front" | "id_card_back"> = ["id_card_front", "id_card_back"];
const OPTIONAL: Array<
  "certificate" | "other" | "nursing_syndicate_card" | "nursing_qualification"
> = ["certificate", "other", "nursing_syndicate_card", "nursing_qualification"];

export default function ProDocumentsScreen() {
  const { t } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const status = provider?.onboarding_status as OnboardingStatus | undefined;
  const docsQ = useProviderDocuments(provider?.id as string | undefined);
  const upload = useSecureUploadDocument();

  return (
    <Page
      title={t("providerDocuments.title")}
      header={
        <ProviderHeader title={t("providerDocuments.title")} action={<ProviderAccountMenu />} />
      }
      queries={[p, docsQ]}
      backgroundColor={colors.surface2}
      contentStyle={{ gap: space.lg, paddingTop: space.xs }}
    >
      <QueryState query={p}>
        <QueryState query={docsQ}>
          {!onboardingEditable(status) ? (
            <Text tone="muted">{t("providerDocuments.readOnly")}</Text>
          ) : null}
          {REQUIRED.map((type) => {
            const doc = docsQ.data?.find((d: { type: string }) => d.type === type);
            const allowed = canUploadDocument(status, type);
            return (
              <DocumentUploadCard
                key={type}
                title={t(`providerDocuments.${type}`)}
                statusLabel={t(`providerDocuments.${doc?.status ?? "missing"}`)}
                rejectedReason={doc?.rejected_reason}
                captured={!!doc}
                disabled={!allowed || upload.isPending}
                onPick={async (file) => {
                  await upload.mutateAsync({ type, file });
                }}
                compact
              />
            );
          })}
          <Text weight="bold" size="sm">
            {`${t("providerDocuments.other")} (${t("providerApply.optionalBadge")})`}
          </Text>
          <Text tone="muted" size="sm">
            {t("providerApply.optionalBenefit")}
          </Text>
          {OPTIONAL.map((type) => {
            const doc = docsQ.data?.find((d: { type: string }) => d.type === type);
            const allowed = canUploadDocument(status, type);
            if (!doc && !allowed) return null;
            return (
              <DocumentUploadCard
                key={type}
                title={t(
                  type === "other"
                    ? "providerDocuments.otherDocument"
                    : `providerDocuments.${type}`,
                )}
                statusLabel={t(`providerDocuments.${doc?.status ?? "missing"}`)}
                rejectedReason={doc?.rejected_reason}
                captured={!!doc}
                disabled={!allowed || upload.isPending}
                onPick={async (file) => {
                  await upload.mutateAsync({ type, file });
                }}
                compact
              />
            );
          })}
          {(docsQ.data ?? [])
            .filter(
              (d: { type: string }) =>
                !REQUIRED.includes(d.type as "id_card_front") &&
                !OPTIONAL.includes(d.type as "certificate"),
            )
            .map((doc: { id: string; type: string; status: string; rejected_reason?: string }) => (
              <View key={doc.id} style={proCard.card}>
                <Text weight="bold">
                  {doc.type === "other"
                    ? t("providerDocuments.otherDocument")
                    : t(`providerDocuments.${doc.type}`, { defaultValue: doc.type })}
                </Text>
                <Text tone="muted">{t(`providerDocuments.${doc.status}`)}</Text>
              </View>
            ))}
        </QueryState>
      </QueryState>
    </Page>
  );
}
