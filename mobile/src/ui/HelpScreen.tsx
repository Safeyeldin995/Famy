import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { type Href, router } from "expo-router";
import { Phone, MessageSquare, ChevronDown, HelpCircle } from "lucide-react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { useSupportContact } from "@/lib/queries";
import { Page, QueryState, ActionError, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { BrandGradientBand } from "@/ui/v2/BrandGradientBand";
import { colors, radius, serviceAccentColors, serviceColors, shadow, space } from "@/ui/theme";

/** Band space under the title for the overlapping contact tiles (design: tiles overlap by 52). */
const BAND_TILE_RESERVE = 60;
const BAND_TILE_OVERLAP = 52;

function leaveTo(backTo: Href) {
  if (router.canGoBack()) router.back();
  else router.navigate(backTo);
}

export function HelpScreen({
  backTo = "/profile" as Href,
  audience = "customer",
}: {
  backTo?: Href;
  /** Providers get their own questions (payouts, commission, no-shows), not the parents' list. */
  audience?: "customer" | "provider";
}) {
  const { t } = useTranslation();
  const q = useSupportContact();
  const [error, setError] = useState(false);
  const [noContact, setNoContact] = useState(false);
  const [expanded, setExpanded] = useState<number | null>(0);
  const open = async (url: string) => {
    try {
      await Linking.openURL(url);
      setError(false);
    } catch {
      setError(true);
    }
  };
  const phone = q.data?.phone?.replace(/[^\d+]/g, "");
  const whatsapp = q.data?.whatsapp?.replace(/\D/g, "");
  // Only true once the query has settled with no contact saved (not while loading or errored before data).
  const noContactSaved = !whatsapp && !phone && !q.isLoading && !q.isError;
  const faqs = t(audience === "provider" ? "helpC.providerFaqs" : "helpC.faqs", {
    returnObjects: true,
  }) as { q: string; a: string }[];
  const showTiles = !!(phone || whatsapp);
  // Keep room for the overlapping tiles while the contact data loads, so the page does not jump.
  const reserveTiles = showTiles || q.isLoading;
  const tiles = [
    {
      key: "whatsapp",
      Icon: MessageSquare,
      title: t("helpC.whatsappCardTitle"),
      body: t("helpC.whatsappCardBody"),
      bodyLtr: false,
      url: whatsapp ? `https://wa.me/${whatsapp}` : null,
      fill: serviceColors.quran,
      accent: serviceAccentColors.quran,
    },
    {
      key: "call",
      Icon: Phone,
      title: t("helpC.callCardTitle"),
      body: q.data?.phone ?? "",
      bodyLtr: true,
      url: phone ? `tel:${phone}` : null,
      fill: serviceColors["elderly-care"],
      accent: serviceAccentColors["elderly-care"],
    },
  ].filter((tile) => tile.url);
  return (
    <View testID="help-screen" style={{ flex: 1 }}>
      <Page
        title={t("helpC.title")}
        queries={[q]}
        scrollHeader
        headerBleed
        header={
          <BrandGradientBand testID="help-gradient-header">
            <SafeAreaView
              edges={["top"]}
              style={{ paddingBottom: reserveTiles ? BAND_TILE_RESERVE : space.lg }}
            >
              <CustomerPageHeader
                onGradient
                title={t("helpC.heroTitle")}
                backTo={backTo}
                onBack={() => leaveTo(backTo)}
              />
            </SafeAreaView>
          </BrandGradientBand>
        }
        contentStyle={{ paddingTop: 0, paddingHorizontal: space.xl, gap: space.lg }}
        footer={
          <View style={{ gap: space.md }}>
            {noContact && noContactSaved ? (
              <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
                <Text tone="muted" testID="help-report-no-contact">
                  {t(
                    audience === "provider"
                      ? "helpC.reportNoContactProvider"
                      : "helpC.reportNoContact",
                  )}
                </Text>
                {audience === "customer" ? (
                  <Button
                    variant="secondary"
                    label={t("helpC.openBookings")}
                    onPress={() => router.push("/bookings")}
                  />
                ) : null}
              </View>
            ) : null}
            <Button
              testID="help-report-issue"
              variant="secondary"
              label={t("helpC.reportIssue")}
              icon={<HelpCircle size={20} color={colors.ink} />}
              disabled={q.isLoading}
              onPress={() => {
                if (whatsapp) {
                  setNoContact(false);
                  void open(
                    `https://wa.me/${whatsapp}?text=${encodeURIComponent(t("helpC.urgentPrefill"))}`,
                  );
                } else if (phone) {
                  setNoContact(false);
                  void open(`tel:${phone}`);
                } else setNoContact(true);
              }}
            />
          </View>
        }
      >
        <View
          style={{
            gap: space.lg,
            marginTop: reserveTiles ? -(BAND_TILE_OVERLAP - space.lg) : space.xl,
          }}
        >
          {/* No contact details saved: hide the contact tiles. Reporting a problem never needs them. */}
          {q.isError || q.isLoading ? <QueryState query={q} skeleton="inline" /> : null}
          {tiles.length ? (
            <View style={{ flexDirection: "row", gap: space.md }}>
              {tiles.map(({ key, Icon, title, body, bodyLtr, url, fill, accent }) => (
                <Pressable
                  key={key}
                  accessibilityRole="button"
                  accessibilityLabel={t(`helpC.${key}`)}
                  onPress={() => url && void open(url)}
                  style={{
                    flex: 1,
                    borderRadius: radius.card,
                    padding: space.lg,
                    alignItems: "flex-start",
                    gap: space.xs,
                    backgroundColor: colors.surface,
                    ...shadow.card,
                  }}
                >
                  <View
                    style={{
                      width: 46,
                      height: 46,
                      borderRadius: radius.pill,
                      alignItems: "center",
                      justifyContent: "center",
                      backgroundColor: fill,
                      marginBottom: space.sm,
                    }}
                  >
                    <Icon size={22} color={accent} />
                  </View>
                  <Text weight="bold">{title}</Text>
                  {body ? (
                    <Text size="caption" tone="muted" style={bodyLtr ? ui.ltr : undefined}>
                      {body}
                    </Text>
                  ) : null}
                </Pressable>
              ))}
            </View>
          ) : null}
          <ActionError error={error} />
          <Text size="h2" weight="bold">
            {t("helpC.faqsTitle")}
          </Text>
          <View
            style={{
              borderRadius: radius.card,
              backgroundColor: colors.surface,
              paddingHorizontal: space.lg,
              ...shadow.card,
            }}
          >
            {faqs.map((f, i) => (
              <Pressable
                key={i}
                accessibilityRole="button"
                accessibilityLabel={f.q}
                accessibilityState={{ expanded: expanded === i }}
                onPress={() => setExpanded(expanded === i ? null : i)}
                style={{
                  paddingVertical: space.lg,
                  borderBottomWidth: i === faqs.length - 1 ? 0 : 1,
                  borderColor: colors.border,
                }}
              >
                <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                  <Text weight="bold" style={{ flex: 1 }}>
                    {f.q}
                  </Text>
                  <ChevronDown
                    size={18}
                    color={colors.mutedLight}
                    style={{ transform: [{ rotate: expanded === i ? "180deg" : "0deg" }] }}
                  />
                </View>
                {expanded === i && (
                  <Text size="caption" tone="muted" style={{ marginTop: space.sm }}>
                    {f.a}
                  </Text>
                )}
              </Pressable>
            ))}
          </View>
        </View>
      </Page>
    </View>
  );
}
