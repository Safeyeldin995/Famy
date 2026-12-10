import { useState, type ReactNode } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useProviderUpdateBookingStatus } from "@/lib/provider/queries";
import { Button } from "@/ui/Button";
import { ActionError } from "@/ui/Page";
import { radius, space } from "@/ui/theme";
import { DeclineSheet } from "./DeclineSheet";

/** Compact decline and accept pair; `leading` (the price) sits at the start of the same row. */
export function BookingRequestActions({ id, leading }: { id: string; leading?: ReactNode }) {
  const { t } = useTranslation();
  const update = useProviderUpdateBookingStatus();
  const [declining, setDeclining] = useState(false);

  return (
    <>
      <View
        style={{
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
          gap: space.sm,
        }}
      >
        {leading ?? <View />}
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Button
            variant="secondary"
            label={t("proRound2.decline")}
            disabled={update.isPending}
            onPress={() => setDeclining(true)}
            style={{ minHeight: 44, minWidth: 76, borderRadius: radius.pill }}
          />
          <Button
            label={t("proWork.accept")}
            loading={update.isPending}
            onPress={() => update.mutate({ id, status: "confirmed" })}
            style={{ minHeight: 44, minWidth: 92, borderRadius: radius.pill }}
          />
        </View>
      </View>
      <ActionError error={update.error} />
      <DeclineSheet
        bookingId={id}
        visible={declining}
        onClose={() => setDeclining(false)}
        title={t("pro.booking.declineConfirm")}
      />
    </>
  );
}
