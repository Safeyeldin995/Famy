import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  promoFitsMode,
  useFeaturedPromoCodes,
  useMyPromoRedemptions,
  type FeaturedPromoCode,
} from "@/lib/queries";
import { validatePromoCode } from "@/lib/bookingQueries";
import { money } from "@/lib/presentation";
import { cairoDateLabel, famyDateLocale } from "@shared/format/cairoTime";
import { colors, fontSize, radius, shadow, space } from "@/ui/theme";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { QueryState } from "@/ui/Page";
import { bodyTextInputProps } from "@/ui/a11y";
import { useInputFont } from "@/ui/auth/useInputFont";

export type AppliedCheckoutPromo = { id: string; discount: number; code: string };

export function CheckoutPromoPicker({
  serviceId,
  serviceMode,
  subtotal,
  applied,
  onApplied,
  bookingError,
  onClearBookingError,
}: {
  serviceId: string;
  serviceMode: "online" | "in_person";
  subtotal: number;
  applied: AppliedCheckoutPromo | null;
  onApplied: (value: AppliedCheckoutPromo | null) => void;
  bookingError?: string;
  onClearBookingError?: () => void;
}) {
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const inputFont = useInputFont("regular");
  const promos = useFeaturedPromoCodes();
  const history = useMyPromoRedemptions();
  const offers = (promos.data ?? []).filter((offer) =>
    promoFitsMode(offer.applicable_mode, serviceMode),
  );
  const [open, setOpen] = useState(false);
  const [manual, setManual] = useState("");
  const [checking, setChecking] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [applyingId, setApplyingId] = useState<string | null>(null);
  const ar = i18n.language.startsWith("ar");

  const applyCode = useCallback(
    async (code: string) => {
      const trimmed = code.trim();
      if (!trimmed) return;
      setChecking(true);
      setSheetError("");
      onClearBookingError?.();
      try {
        const r = await validatePromoCode(trimmed, serviceId, subtotal, serviceMode);
        if (r.ok) {
          onApplied({ id: r.promo_code_id, discount: r.discount_amount, code: trimmed });
          setManual("");
          setOpen(false);
        } else {
          setSheetError(
            t(`bookFlow.promoError.${r.reason}`, {
              defaultValue: t("bookFlow.promoError.not_found"),
            }),
          );
        }
      } catch {
        setSheetError(t("common.somethingWentWrong"));
      } finally {
        setChecking(false);
        setApplyingId(null);
      }
    },
    [onApplied, onClearBookingError, serviceId, serviceMode, subtotal, t],
  );

  const remove = () => {
    onApplied(null);
    setManual("");
    setSheetError("");
    onClearBookingError?.();
  };

  return (
    <View style={{ gap: space.sm }}>
      {applied ? (
        <View style={styles.appliedRow}>
          <View style={styles.codeBadge}>
            <Text weight="heavy" tone="brand" style={uiLtr}>
              {applied.code}
            </Text>
          </View>
          <View style={{ flex: 1, gap: space.xs }}>
            <Text weight="bold">{t("bookFlow.promoApplied2")}</Text>
            <Text size="caption" tone="muted">
              {t("bookFlow.promoApplied", { amount: money(applied.discount, i18n.language) })}
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("bookFlow.promoRemove")}
            onPress={remove}
            style={styles.chipRemove}
          >
            <X size={18} color={colors.muted} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("bookFlow.promoShowCodes")}
          onPress={() => {
            setManual("");
            setSheetError("");
            setOpen(true);
          }}
          style={[styles.triggerCard, shadow.card]}
        >
          <View style={styles.percentTile}>
            <Text weight="heavy" tone="brand">
              %
            </Text>
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text weight="bold" size="label">
              {t("bookFlow.promoCardTitle")}
            </Text>
            <Text size="caption" tone="muted">
              {t("bookFlow.promoCardHint", { count: offers.length })}
            </Text>
          </View>
          <Text size="caption" weight="bold" style={{ color: colors.brandText }}>
            {t("bookFlow.promoShowCodes")}
          </Text>
        </Pressable>
      )}
      {bookingError ? (
        <Text tone="danger" size="sm" accessibilityLiveRegion="polite">
          {bookingError}
        </Text>
      ) : null}
      <Modal visible={open} transparent animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={styles.modal}>
          <Pressable
            style={StyleSheet.absoluteFill}
            onPress={() => setOpen(false)}
            accessibilityRole="button"
            accessibilityLabel={t("providerApply.close")}
          />
          <View
            accessibilityViewIsModal
            style={[styles.sheet, { paddingBottom: Math.max(insets.bottom, space.xl) }]}
          >
            <View style={styles.grab} />
            <View style={styles.heading}>
              <Text weight="bold" size="h2">
                {t("bookFlow.promoSheetTitle")}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("providerApply.close")}
                onPress={() => setOpen(false)}
                style={styles.close}
              >
                <X size={18} color={colors.foreground} />
              </Pressable>
            </View>

            <View style={[styles.manualRow, ar && { flexDirection: "row-reverse" }]}>
              <TextInput
                {...bodyTextInputProps}
                value={manual}
                onChangeText={setManual}
                editable={!checking}
                placeholder={t("bookFlow.promoPlaceholder")}
                placeholderTextColor={colors.mutedLight}
                style={[
                  styles.manualInput,
                  { fontFamily: inputFont },
                  ar ? { textAlign: "right", writingDirection: "rtl" } : uiLtr,
                ]}
                autoCapitalize="characters"
                autoCorrect={false}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("bookFlow.promoApply")}
                disabled={!manual.trim() || checking}
                onPress={() => void applyCode(manual)}
                style={({ pressed }) => [
                  styles.applyBtn,
                  pressed && { opacity: 0.9 },
                  (!manual.trim() || checking) && { opacity: 0.5 },
                ]}
              >
                <Text weight="bold" size="label">
                  {t("bookFlow.promoApply")}
                </Text>
              </Pressable>
            </View>
            {sheetError ? (
              <Text tone="danger" size="sm" accessibilityLiveRegion="polite">
                {sheetError}
              </Text>
            ) : null}

            <Text size="caption" tone="muted" style={{ marginTop: space.sm }}>
              {t("bookFlow.promoAvailableTitle")}
            </Text>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 260 }}>
              <QueryState query={promos} empty={!offers.length}>
                {!offers.length ? (
                  <Text tone="muted" size="sm">
                    {t("promoCodes.availableEmptyBody")}
                  </Text>
                ) : (
                  <View>
                    {offers.map((offer, index) => (
                      <CheckoutPromoOfferRow
                        key={offer.id}
                        offer={offer}
                        busy={applyingId === offer.id}
                        dimmed={false}
                        onUse={() => {
                          setApplyingId(offer.id);
                          void applyCode(offer.code);
                        }}
                        divider={index < offers.length - 1}
                      />
                    ))}
                  </View>
                )}
              </QueryState>
            </ScrollView>

            <Text size="caption" tone="muted" style={{ marginTop: space.md }}>
              {t("bookFlow.promoHistoryTitle")}
            </Text>
            <ScrollView style={{ maxHeight: 160 }}>
              <QueryState query={history} empty={!history.data?.length}>
                {!history.data?.length ? (
                  <Text tone="muted" size="sm">
                    {t("promoCodes.historyEmptyBody")}
                  </Text>
                ) : (
                  <View>
                    {history.data.map((row, index) => (
                      <CheckoutPromoHistoryRow
                        key={row.id}
                        code={row.bookings?.promo_code ?? "—"}
                        title={
                          (ar
                            ? row.bookings?.promo_description_ar
                            : row.bookings?.promo_description_en) ??
                          row.bookings?.promo_description_en ??
                          ""
                        }
                        meta={t("promoCodes.used")}
                        statusLabel={t("bookFlow.promoStatusUsed")}
                        divider={index < (history.data?.length ?? 0) - 1}
                      />
                    ))}
                  </View>
                )}
              </QueryState>
            </ScrollView>

            <Text size="caption" tone="muted" style={{ marginTop: space.sm }}>
              {t("bookFlow.promoOnePerBooking")}
            </Text>
          </View>
        </View>
      </Modal>
    </View>
  );
}

function CheckoutPromoOfferRow({
  offer,
  onUse,
  busy,
  dimmed,
  divider,
}: {
  offer: FeaturedPromoCode;
  onUse: () => void;
  busy: boolean;
  dimmed: boolean;
  divider: boolean;
}) {
  const { t, i18n } = useTranslation();
  const description =
    (i18n.language === "ar" ? offer.description_ar : offer.description_en) || offer.description_en;
  const discount =
    offer.discount_type === "percentage"
      ? t("promoCodes.discountPercent", { value: offer.discount_value })
      : t("promoCodes.discountFixed", { amount: money(offer.discount_value, i18n.language) });
  const expires = offer.expires_at
    ? t("promoCodes.expires", {
        date: cairoDateLabel(offer.expires_at, famyDateLocale(i18n.language), {
          day: "numeric",
          month: "long",
        }),
      })
    : null;
  return (
    <>
      <View style={[styles.listRow, dimmed && { opacity: 0.55 }]}>
        <View style={styles.codeBadge}>
          <Text weight="heavy" tone="brand" size="label" style={uiLtr}>
            {offer.code}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text weight="bold" size="label">
            {discount}
            {description ? ` · ${description}` : ""}
          </Text>
          {expires ? (
            <Text size="caption" tone="muted">
              {expires}
            </Text>
          ) : null}
        </View>
        <Button
          label={busy ? "" : t("bookFlow.promoUse")}
          loading={busy}
          onPress={onUse}
          style={styles.useBtn}
        />
      </View>
      {divider ? <View style={styles.divider} /> : null}
    </>
  );
}

function CheckoutPromoHistoryRow({
  code,
  title,
  meta,
  statusLabel,
  divider,
}: {
  code: string;
  title: string;
  meta: string;
  statusLabel: string;
  divider: boolean;
}) {
  return (
    <>
      <View style={[styles.listRow, { opacity: 0.55 }]}>
        <View style={[styles.codeBadge, styles.codeBadgeMuted]}>
          <Text weight="heavy" tone="muted" size="label" style={uiLtr}>
            {code}
          </Text>
        </View>
        <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
          <Text weight="bold" size="label">
            {title}
          </Text>
          <Text size="caption" tone="muted">
            {meta}
          </Text>
        </View>
        <View style={styles.statusPill}>
          <Text size="caption" tone="muted" weight="bold">
            {statusLabel}
          </Text>
        </View>
      </View>
      {divider ? <View style={styles.divider} /> : null}
    </>
  );
}

const uiLtr = { writingDirection: "ltr" as const, direction: "ltr" as const };

const styles = StyleSheet.create({
  triggerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: 22,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    minHeight: 56,
  },
  percentTile: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.brandTint,
    alignItems: "center",
    justifyContent: "center",
  },
  appliedRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: colors.brandTint,
    borderRadius: 22,
    borderWidth: 2,
    borderColor: colors.brand,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
  },
  chipRemove: {
    minHeight: 44,
    minWidth: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  modal: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(26,15,22,.45)" },
  sheet: {
    maxHeight: "92%",
    backgroundColor: colors.surface,
    borderTopStartRadius: 28,
    borderTopEndRadius: 28,
    paddingHorizontal: space.xl,
    paddingTop: space.md,
    gap: space.sm,
  },
  grab: {
    height: 5,
    width: 40,
    borderRadius: 3,
    backgroundColor: colors.border,
    alignSelf: "center",
  },
  heading: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  close: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: colors.surface2,
  },
  manualRow: { flexDirection: "row", gap: space.sm, marginTop: space.sm },
  manualInput: {
    flex: 1,
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: 14,
    paddingHorizontal: space.lg,
    fontSize: fontSize.label,
    color: colors.ink,
  },
  applyBtn: {
    minHeight: 50,
    paddingHorizontal: space.lg,
    borderRadius: 14,
    borderWidth: 1.5,
    borderColor: colors.ink,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  listRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.lg,
  },
  codeBadge: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.brand,
    borderRadius: 12,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.brandTint,
  },
  codeBadgeMuted: {
    borderColor: colors.selectionRadioOff,
    backgroundColor: colors.surface2,
  },
  useBtn: {
    minHeight: 38,
    paddingHorizontal: space.lg,
    shadowOpacity: 0,
    elevation: 0,
  },
  statusPill: {
    backgroundColor: colors.surface2,
    borderRadius: 999,
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
  },
  divider: { height: 1, backgroundColor: colors.border },
});
