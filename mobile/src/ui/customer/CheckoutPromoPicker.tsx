import { useCallback, useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { X } from "lucide-react-native";
import { useTranslation } from "react-i18next";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { FeaturedPromoCode } from "@/lib/queries";
import { useCheckoutPromoCodes, useCheckoutPromoHistory } from "@/lib/checkoutPromoQueries";
import { cairoDateLabel, famyDateLocale } from "@shared/format/cairoTime";
import { validatePromoCode } from "@/lib/bookingQueries";
import { money } from "@/lib/presentation";
import { promoDescription, promoDiscountLabel } from "@shared/promo/display";
import { colors, fontSize, fonts, radius, shadow, space } from "@/ui/theme";
import { bodyTextInputProps } from "@/ui/a11y";
import { Text } from "@/ui/Text";
import { SheetKeyboardView } from "@/ui/SheetKeyboardView";
import { Button } from "@/ui/Button";
import { QueryState } from "@/ui/Page";

import type { AppliedCheckoutPromo } from "@shared/promo/reconcileAppliedCheckoutPromo";

export type { AppliedCheckoutPromo };

const uiLtr = { writingDirection: "ltr" as const, direction: "ltr" as const };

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
  const [open, setOpen] = useState(false);
  const promos = useCheckoutPromoCodes(serviceId, serviceMode, subtotal);
  const history = useCheckoutPromoHistory(open);
  const offers = promos.data ?? [];
  const [manual, setManual] = useState("");
  const [checking, setChecking] = useState(false);
  const [sheetError, setSheetError] = useState("");
  const [applyingId, setApplyingId] = useState<string | null>(null);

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
          onApplied({
            id: r.promo_code_id,
            discount: r.discount_amount,
            code: trimmed,
            validatedSubtotal: subtotal,
          });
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
          testID="promo-open"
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
              {offers.length === 0
                ? t("bookFlow.promoCardHintNone")
                : t("bookFlow.promoCardHint", { count: offers.length })}
            </Text>
          </View>
          <Text size="caption" weight="bold" tone="brand">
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
        <SheetKeyboardView style={styles.modal}>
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
                testID="promo-close"
                accessibilityRole="button"
                accessibilityLabel={t("providerApply.close")}
                onPress={() => setOpen(false)}
                style={styles.close}
              >
                <X size={18} color={colors.foreground} />
              </Pressable>
            </View>
            <View style={styles.inputRow}>
              <TextInput
                testID="promo-input"
                {...bodyTextInputProps()}
                accessibilityLabel={t("bookFlow.promoEnterCode")}
                placeholder={t("bookFlow.promoEnterCode")}
                placeholderTextColor={colors.muted}
                value={manual}
                onChangeText={setManual}
                editable={!checking}
                autoCapitalize="characters"
                autoCorrect={false}
                style={[
                  styles.input,
                  { fontFamily: (i18n.language === "ar" ? fonts.ar : fonts.en).regular },
                ]}
              />
              <Button
                testID="promo-apply"
                variant="secondary"
                label={t("bookFlow.promoApply")}
                loading={checking && !applyingId}
                disabled={!manual.trim()}
                onPress={() => void applyCode(manual)}
                style={styles.applyBtn}
              />
            </View>
            {sheetError ? (
              <Text tone="danger" size="sm" accessibilityLiveRegion="polite">
                {sheetError}
              </Text>
            ) : null}
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 360 }}>
              <Text weight="bold" tone="muted" size="caption">
                {t("bookFlow.promoAvailableTitle")}
              </Text>
              <QueryState query={promos} skeleton="inline">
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
              <Text weight="bold" tone="muted" size="caption" style={{ marginTop: space.md }}>
                {t("bookFlow.promoPreviousTitle")}
              </Text>
              <QueryState query={history} skeleton="inline">
                {!history.data?.length ? (
                  <Text tone="muted" size="sm">
                    {t("promoCodes.historyEmptyBody")}
                  </Text>
                ) : (
                  <View>
                    {history.data.map((row) => (
                      <View
                        key={`${row.kind}-${row.promo_code_id}-${row.event_at}`}
                        style={styles.pastRow}
                      >
                        <View style={styles.pastBadge}>
                          <Text weight="heavy" tone="muted" size="label" style={uiLtr}>
                            {row.code}
                          </Text>
                        </View>
                        <Text size="caption" tone="muted" style={{ flex: 1, minWidth: 0 }}>
                          {cairoDateLabel(row.event_at, famyDateLocale(i18n.language), {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                          })}
                        </Text>
                        <View style={styles.pastStatus}>
                          <Text size="xs" weight="bold" tone="muted">
                            {row.kind === "used"
                              ? t("promoCodes.used")
                              : t("bookFlow.promoStatusExpired")}
                          </Text>
                        </View>
                      </View>
                    ))}
                  </View>
                )}
              </QueryState>
            </ScrollView>
            <Text size="caption" tone="muted">
              {t("bookFlow.promoOnePerBooking")}
            </Text>
          </View>
        </SheetKeyboardView>
      </Modal>
    </View>
  );
}

function CheckoutPromoOfferRow({
  offer,
  onUse,
  busy,
  divider,
}: {
  offer: FeaturedPromoCode;
  onUse: () => void;
  busy: boolean;
  divider: boolean;
}) {
  const { t, i18n } = useTranslation();
  const description = promoDescription(offer, i18n.language);
  const discount = promoDiscountLabel(offer, t, i18n.language);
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
      <View style={styles.listRow}>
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

const styles = StyleSheet.create({
  triggerCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    backgroundColor: colors.surface,
    borderRadius: radius.card,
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
    borderRadius: radius.card,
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
  modal: {
    flex: 1,
    justifyContent: "flex-end",
    backgroundColor: colors.scrimPlum,
  },
  sheet: {
    maxHeight: "88%",
    backgroundColor: colors.surface,
    borderTopStartRadius: radius.sheet,
    borderTopEndRadius: radius.sheet,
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
  inputRow: { flexDirection: "row", alignItems: "center", gap: space.sm },
  input: {
    flex: 1,
    minHeight: 50,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.time,
    paddingHorizontal: space.md,
    fontSize: fontSize.body,
    color: colors.foreground,
    backgroundColor: colors.surface,
  },
  applyBtn: {
    minHeight: 50,
    paddingHorizontal: space.lg,
    borderColor: colors.ink,
    shadowOpacity: 0,
    elevation: 0,
  },
  pastRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingVertical: space.md,
    opacity: 0.7,
  },
  pastBadge: {
    borderWidth: 2,
    borderStyle: "dashed",
    borderColor: colors.selectionRadioOff,
    borderRadius: radius.sm,
    paddingHorizontal: space.sm,
    paddingVertical: space.xs,
    backgroundColor: colors.surface2,
  },
  pastStatus: {
    paddingHorizontal: space.md,
    paddingVertical: space.xs,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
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
    borderRadius: radius.sm,
    paddingHorizontal: 10,
    paddingVertical: 6,
    backgroundColor: colors.brandTint,
  },
  divider: {
    height: 1,
    backgroundColor: colors.border,
  },
  useBtn: {
    minHeight: 38,
    paddingHorizontal: space.lg,
    shadowOpacity: 0,
    elevation: 0,
  },
});
