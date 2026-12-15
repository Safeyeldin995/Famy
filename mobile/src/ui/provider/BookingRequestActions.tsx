import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useProviderUpdateBookingStatus } from "@/lib/provider/queries";
import { Button } from "@/ui/Button";
import { ActionError } from "@/ui/Page";
import { radius, space } from "@/ui/theme";
import { DeclineSheet } from "./DeclineSheet";

/** Accept (primary, twice the width) and Decline (outline): 50px pill buttons. */
export function BookingRequestActions({ id }: { id: string }) {
  const { t } = useTranslation();
  const update = useProviderUpdateBookingStatus();
  const [declining, setDeclining] = useState(false);

  return (
    <>
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <Button
          variant="secondary"
          label={t("proRound2.decline")}
          disabled={update.isPending}
          onPress={() => setDeclining(true)}
          style={{ flex: 1, minHeight: 50, borderRadius: radius.pill }}
        />
        <Button
          label={t("proWork.accept")}
          loading={update.isPending}
          onPress={() => update.mutate({ id, status: "confirmed" })}
          style={{ flex: 2, minHeight: 50, borderRadius: radius.pill }}
        />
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
