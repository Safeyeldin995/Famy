import { useState } from "react";
import { Linking, Pressable, View } from "react-native";
import { type Href, router } from "expo-router";
import { Phone, MessageSquare, ChevronDown } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useSupportContact } from "@/lib/queries";
import { Page, QueryState, ActionError, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { colors, radius, shadow, space } from "@/ui/theme";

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
  return (
    <View testID="help-screen" style={{ flex: 1 }}>
      <Page
        title={t("helpC.title")}
        queries={[q]}
        header={
          <View testID="help-gradient-header">
            <CustomerPageHeader
              title={t("helpC.title")}
              backTo={backTo}
              onBack={() => leaveTo(backTo)}
            />
          </View>
        }
        contentStyle={{ paddingTop: space.lg, gap: space.lg }}
      >
        <Text size="h1" weight="bold">
          {t("helpC.heroTitle")}
        </Text>
        {/* No contact details saved: hide the contact cards. Reporting a problem never needs them. */}
        {q.isError || q.isLoading ? <QueryState query={q} skeleton="inline" /> : null}
        {phone || whatsapp ? (
          <View style={{ flexDirection: "row", gap: space.md }}>
            {[
              {
                key: "whatsapp",
                Icon: MessageSquare,
                title: t("helpC.whatsappCardTitle"),
                url: whatsapp ? `https://wa.me/${whatsapp}` : null,
              },
              {
                key: "call",
                Icon: Phone,
                title: t("helpC.callCardTitle"),
                url: phone ? `tel:${phone}` : null,
              },
            ].map(({ key, Icon, title, url }) => (
              <Pressable
                key={key}
                accessibilityRole="button"
                accessibilityLabel={t(`helpC.${key}`)}
                disabled={!url}
                onPress={() => url && void open(url)}
                style={{
                  flex: 1,
                  borderRadius: radius.lg,
                  padding: space.lg,
                  alignItems: "flex-start",
                  gap: space.md,
                  backgroundColor: colors.surface,
                  opacity: url ? 1 : 0.5,
                  ...shadow.card,
                }}
              >
                <View
                  style={{
                    width: 44,
                    height: 44,
                    borderRadius: 22,
                    alignItems: "center",
                    justifyContent: "center",
                    backgroundColor: colors.brand,
                  }}
                >
                  <Icon size={20} color="white" />
                </View>
                <Text size="label" weight="bold">
                  {title}
                </Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        <ActionError error={error} />
        <Text size="xs" weight="bold" style={{ marginTop: space.sm }}>
          {t("helpC.faqsTitle")}
        </Text>
        <View
          style={{
            borderRadius: radius.lg,
            backgroundColor: colors.surface,
            overflow: "hidden",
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
                padding: space.lg,
                borderBottomWidth: i === faqs.length - 1 ? 0 : 1,
                borderColor: colors.border,
              }}
            >
              <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
                <Text weight="heavy" style={{ flex: 1 }}>
                  {f.q}
                </Text>
                <ChevronDown
                  size={16}
                  color={colors.muted}
                  style={{ transform: [{ rotate: expanded === i ? "180deg" : "0deg" }] }}
                />
              </View>
              {expanded === i && (
                <Text size="xs" tone="muted" style={{ marginTop: space.sm, lineHeight: 20 }}>
                  {f.a}
                </Text>
              )}
            </Pressable>
          ))}
        </View>
        <Button
          testID="help-report-issue"
          variant="secondary"
          label={t("helpC.reportIssue")}
          disabled={q.isLoading}
          onPress={() => {
            if (whatsapp) {
              setNoContact(false);
              void open(
                `https://wa.me/${whatsapp}?text=${encodeURIComponent(t("helpC.urgentPrefill"))}`,
              );
            } else setNoContact(true);
          }}
        />
        {noContact && noContactSaved ? (
          <View style={{ gap: space.md }} accessibilityLiveRegion="polite">
            <Text tone="muted" testID="help-report-no-contact">
              {t(
                audience === "provider" ? "helpC.reportNoContactProvider" : "helpC.reportNoContact",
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
      </Page>
    </View>
  );
}
