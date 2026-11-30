import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { useBookingCases, useReportNoShow } from "@/lib/caseQueries";
import { providerCustomerNoShowOption } from "@/lib/customerCasesPure";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { Field } from "@/ui/Page";
import { useToast } from "@/ui/Toast";
import { space } from "@/ui/theme";

/**
 * «العميل مش موجود» on an in-person booking (issue 680): the provider set off or
 * arrived and nobody is there. Sends report_no_show (the same RPC as the web
 * button); the server checks the status, the caller and duplicates, moves the
 * booking to no_show and records the customer no-show fee for review.
 */
export function ProviderCustomerNoShow({
  bookingId,
  status,
  serviceMode,
  startAt,
  nowMs,
}: {
  bookingId: string;
  status: string;
  serviceMode: string | null | undefined;
  startAt: string | null | undefined;
  nowMs: number;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const cases = useBookingCases(bookingId);
  const report = useReportNoShow();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [failed, setFailed] = useState(false);

  const { canReport, reportOpen } = providerCustomerNoShowOption({
    bookingStatus: status,
    serviceMode,
    startAt,
    now: new Date(nowMs),
    noShowReports: cases.data?.noShows,
  });

  if (reportOpen) {
    return (
      <Text size="sm" tone="muted" style={{ textAlign: "center" }}>
        {t("pro.customerNoShow.reportOpen")}
      </Text>
    );
  }
  // Wait for the cases so the button never shows over a report already sent.
  if (!canReport || !cases.data) return null;

  if (!open) {
    return (
      <Button
        variant="ghost"
        label={t("pro.customerNoShow.button")}
        onPress={() => {
          setReason("");
          setFailed(false);
          setOpen(true);
        }}
      />
    );
  }

  const send = () => {
    const text = reason.trim();
    if (!text) return;
    setFailed(false);
    report.mutate(
      { bookingId, reason: text },
      {
        onSuccess: () => {
          setOpen(false);
          toast.show(t("pro.customerNoShow.sent"));
        },
        onError: () => setFailed(true),
      },
    );
  };

  return (
    <View style={{ gap: space.sm }}>
      <Text weight="bold">{t("pro.customerNoShow.title")}</Text>
      <Text size="sm" tone="muted">
        {t("pro.customerNoShow.hint")}
      </Text>
      <Field
        label={t("pro.customerNoShow.reasonLabel")}
        value={reason}
        onChangeText={setReason}
        multiline
      />
      <Text size="sm" tone="muted">
        {t("pro.customerNoShow.warning")}
      </Text>
      {failed ? (
        <Text tone="danger" accessibilityLiveRegion="polite">
          {t("pro.customerNoShow.failed")}
        </Text>
      ) : null}
      <Button
        label={t("pro.customerNoShow.send")}
        disabled={!reason.trim()}
        loading={report.isPending}
        onPress={send}
      />
      <Button
        variant="secondary"
        label={t("pro.customerNoShow.back")}
        disabled={report.isPending}
        onPress={() => setOpen(false)}
      />
    </View>
  );
}
