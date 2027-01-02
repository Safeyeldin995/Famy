import { router } from "expo-router";
import { useState } from "react";
import { Pressable, View } from "react-native";
import { Home, Briefcase, Users, MapPin, Pencil, Trash2, Plus, Star } from "lucide-react-native";
import { customerNumber } from "@/lib/customerFormat";
import { colors, radius, space } from "@/ui/theme";
import { useToast } from "@/ui/Toast";
import { customerAreaLabel } from "../../../../src/components/famio/customerAreaLabel";
import { useTranslation } from "react-i18next";
import { useAddresses, useSetDefaultAddress, useDeleteAddress } from "@/lib/queries";
import { useActiveZones } from "@/lib/bookingQueries";
import { addressHasPinAreaMismatch } from "@shared/geo/addressPinArea";
import { addressDeleteErrorKey } from "@shared/addressErrors";
import { Page, QueryState, Confirm, ActionError } from "@/ui/Page";
import { customerStyle } from "@/ui/customer/Primitives";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";

export default function Addresses() {
  const { t, i18n } = useTranslation();
  const toast = useToast();
  const q = useAddresses();
  const zones = useActiveZones();
  const setDefault = useSetDefaultAddress();
  const remove = useDeleteAddress();
  const [selected, setSelected] = useState<string | null>(null);
  return (
    <Page
      title={t("profile.addresses")}
      queries={[q]}
      header={
        <CustomerPageHeader
          title={t("addresses.title")}
          subtitle={t(q.data?.length ? "addresses.subtitle" : "customerRound2.emptyAddressesBody")}
          backTo="/profile"
        />
      }
    >
      <View style={[customerStyle.card, customerStyle.row]}>
        <View style={{ flex: 1 }}>
          <Text weight="heavy">
            {t("customerRound2.addressCount", {
              countLabel: customerNumber(q.data?.length ?? 0, i18n.language),
            })}
          </Text>
          <Text size="xs" tone="muted">
            {t("addresses.subtitle")}
          </Text>
        </View>
        <Button
          style={{ minHeight: 44, borderRadius: 999, paddingHorizontal: space.md }}
          icon={<Plus size={14} color={colors.surface} />}
          label={t("addresses.addAddress")}
          onPress={() => router.push("/addresses/new")}
        />
      </View>
      <ActionError error={setDefault.error} />
      {remove.error ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {t(addressDeleteErrorKey(remove.error))}
        </Text>
      ) : null}
      {selected && (
        <Confirm
          title={t("mobile.deleteAddress")}
          body={t("mobile.deleteAddressBody")}
          busy={remove.isPending}
          onCancel={() => setSelected(null)}
          onConfirm={() =>
            remove.mutate(selected, {
              onSuccess: () => {
                setSelected(null);
                toast.show(t("mobile.addressDeleted"));
              },
              onError: () => setSelected(null),
            })
          }
        />
      )}
      <QueryState query={q} empty={!q.data?.length} emptyKey="customerHome.addressHint">
        {q.data?.map((a) => {
          const Icon =
            a.label === "home"
              ? Home
              : a.label === "work"
                ? Briefcase
                : a.label === "family"
                  ? Users
                  : MapPin;
          return (
            <View key={a.id} style={[customerStyle.card, { padding: 0, gap: 0 }]}>
              <View style={{ padding: space.lg, flexDirection: "row", gap: space.md }}>
                <View
                  style={{
                    width: 48,
                    height: 48,
                    borderRadius: 24,
                    backgroundColor: colors.brandTint,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Icon size={20} color={colors.brand} />
                </View>
                <View style={{ flex: 1, gap: space.xs }}>
                  <View
                    style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap", alignItems: "center" }}
                  >
                    <Text size="lg" weight="heavy">
                      {a.label === "other"
                        ? a.custom_label || t("addresses.label.other")
                        : t(`addresses.label.${a.label}`)}
                    </Text>
                    {a.is_default && (
                      <Text
                        size="xs"
                        tone="brand"
                        weight="bold"
                        style={{
                          backgroundColor: colors.brandTint,
                          borderRadius: 999,
                          paddingHorizontal: space.sm,
                        }}
                      >
                        {t("addresses.default")}
                      </Text>
                    )}
                  </View>
                  <Text size="xs" tone="muted">
                    {[
                      a.street ?? a.line1,
                      a.building,
                      a.compound,
                      a.area ? customerAreaLabel(a.area, t) : "",
                    ]
                      .filter(Boolean)
                      .join(", ")}
                  </Text>
                  {(a.lat == null || a.lng == null) && (
                    <Text size="xs" tone="brand">
                      {t("addresses.missingLocation")}
                    </Text>
                  )}
                  {a.lat != null &&
                    a.lng != null &&
                    zones.data?.length &&
                    addressHasPinAreaMismatch(a, zones.data) && (
                      <Text size="xs" tone="danger">
                        {t("addresses.pinOutsideChosenArea", {
                          area: customerAreaLabel(a.area ?? "", t),
                        })}
                      </Text>
                    )}
                </View>
              </View>
              <View
                style={{
                  flexDirection: "row",
                  gap: space.sm,
                  padding: space.lg,
                  paddingTop: space.md,
                  borderTopWidth: 1,
                  borderTopColor: colors.border,
                }}
              >
                {!a.is_default && (
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={t("mobile.setDefault")}
                    disabled={setDefault.isPending}
                    onPress={() =>
                      setDefault.mutate(a.id, {
                        onSuccess: () => toast.show(t("addresses.saved")),
                      })
                    }
                    style={{
                      flex: 1,
                      minHeight: 44,
                      borderRadius: 999,
                      backgroundColor: colors.surface2,
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text size="xs" weight="heavy">
                      {t("addresses.makeDefault")}
                    </Text>
                  </Pressable>
                )}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("common.edit")}
                  onPress={() => router.push({ pathname: "/addresses/[id]", params: { id: a.id } })}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 999,
                    backgroundColor: colors.surface2,
                    flexDirection: "row",
                    gap: space.xs,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Pencil size={12} color={colors.foreground} />
                  <Text size="xs" weight="heavy">
                    {t("common.edit")}
                  </Text>
                </Pressable>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel={t("common.delete")}
                  disabled={remove.isPending || setDefault.isPending}
                  onPress={() => setSelected(a.id)}
                  style={{
                    flex: 1,
                    minHeight: 44,
                    borderRadius: 999,
                    backgroundColor: colors.brandTint,
                    flexDirection: "row",
                    gap: space.xs,
                    alignItems: "center",
                    justifyContent: "center",
                  }}
                >
                  <Trash2 size={12} color={colors.brand} />
                  <Text size="xs" weight="heavy" tone="brand">
                    {t("common.delete")}
                  </Text>
                </Pressable>
              </View>
            </View>
          );
        })}
      </QueryState>
    </Page>
  );
}
