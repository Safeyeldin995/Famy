import { View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import { proState } from "@shared/provider/proHomeModel";
import { isTutoringCategorySlug } from "@/lib/tutoring/teachingCapabilities";
import { useMyProvider } from "@/lib/provider/queries";
import { useMyProviderServicesDetailed } from "@/lib/provider/profileQueries";
import { useMyMarketplaceEligibility } from "@/lib/provider/proHomeQueries";
import { serviceStatusWord } from "@/lib/provider/proServiceView";
import { localized, money } from "@/lib/presentation";
import { Page, QueryState } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { ChevronRow, LockedRow, Pill } from "@/ui/provider/ProHome";
import { v5Card } from "@/ui/provider/v5";
import { colors, space } from "@/ui/theme";

type Row = {
  service_id: string;
  price_override: number | null;
  status?: string | null;
  service?: { name_ar?: string; name_en?: string; pricing_model?: string; category?: { slug?: string } } | null;
};

export default function ProServicesScreen() {
  const { t, i18n } = useTranslation();
  const p = useMyProvider();
  const provider = p.data as Record<string, unknown> | null | undefined;
  const providerId = provider?.id as string | undefined;
  const state = proState(provider?.onboarding_status as string | undefined);
  const approved = state === "approved";
  const mineQ = useMyProviderServicesDetailed(providerId);
  const eligQ = useMyMarketplaceEligibility(approved ? providerId : undefined);
  const rows = (mineQ.data ?? []) as unknown as Row[];
  const lang = i18n.language;
  const priceLine = (r: Row) => {
    if (r.price_override == null) return t("proHome.noPrice");
    const price = money(r.price_override, lang).replace(/\s*(EGP|جنيه|ج\.م\.?)\s*/g, "").trim();
    if (isTutoringCategorySlug(r.service?.category?.slug)) return t("proHome.perSession", { price });
    return r.service?.pricing_model === "hourly" ? t("proHome.perHour", { price }) : money(r.price_override, lang);
  };
  return (
    <Page title={t("proHome.servicesRow")} queries={[p, mineQ]} backgroundColor={colors.surface2} contentStyle={{ gap: space.lg }}>
      <QueryState query={mineQ} empty={!rows.length} emptyKey="mobile.empty">
        <View style={v5Card}>
          {state === "review" ? (
            <>
              <Pill tone="wait">{t("proHome.reviewPill")}</Pill>
              <Text tone="muted">{t("proHome.servicesNote")}</Text>
            </>
          ) : null}
          {rows.map((r) => {
            const name = localized(r.service ?? null, lang);
            const word = serviceStatusWord(
              r.status,
              (eligQ.data ?? []).find((e) => e.service_id === r.service_id),
            );
            const value = [priceLine(r), word ? t(`proHome.${word}`) : ""].filter(Boolean).join(" · ");
            if (!approved) return <LockedRow key={r.service_id} label={name} value={priceLine(r)} />;
            return (
              <ChevronRow
                key={r.service_id}
                testID={`pro-service-${r.service_id}`}
                label={name}
                value={value}
                onPress={() =>
                  r.status === "rejected"
                    ? router.push("/pro-profile-edit")
                    : router.push({ pathname: "/pro-service", params: { id: r.service_id } })
                }
              />
            );
          })}
        </View>
      </QueryState>
      {approved ? (
        <Button
          variant="secondary"
          label={t("proHome.addService")}
          onPress={() => router.push("/pro-profile-edit")}
        />
      ) : null}
    </Page>
  );
}
