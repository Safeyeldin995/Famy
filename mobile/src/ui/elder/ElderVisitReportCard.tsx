import { readFailed } from "@shared/query/readPolicy";
import { useEffect, useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { ClipboardList, Pencil } from "lucide-react-native";
import {
  ELDER_VISIT_CONDITIONS,
  emptyElderVisitDraft,
  elderVisitDraftFromReport,
  elderVisitReportExpected,
  elderVisitStarted,
  validateElderVisitDraft,
  type ElderVisitReport,
} from "@shared/elderVisitReports/elderVisitReports";
import { useElderVisitReport, useSubmitElderVisitReport } from "@/lib/elderVisitReportQueries";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";
import { Field, Choices, ui } from "@/ui/Page";
import { useToast } from "@/ui/Toast";
import { customerStyle } from "@/ui/customer/Primitives";
import { colors, radius, space } from "@/ui/theme";

export function ElderVisitReportCard({
  bookingId,
  bookingStatus,
  categorySlug,
  viewerRole,
}: {
  bookingId: string;
  bookingStatus: string;
  categorySlug?: string | null;
  viewerRole?: "customer" | "provider" | null;
}) {
  const { t } = useTranslation();
  const toast = useToast();
  const [editing, setEditing] = useState(false);
  const isProvider = viewerRole === "provider";
  const expected = elderVisitReportExpected(bookingStatus);
  // The family reads an existing report in every status.
  const enabled = categorySlug === "elderly-care" && (!isProvider || expected);
  const q = useElderVisitReport(bookingId, enabled);
  const submit = useSubmitElderVisitReport(bookingId);
  const [draft, setDraft] = useState(emptyElderVisitDraft);

  useEffect(() => {
    if (q.data) setDraft(elderVisitDraftFromReport(q.data));
  }, [q.data]);

  if (!enabled) return null;
  // Where no report is expected, only an existing one shows, or that it could not be read.
  if (!q.data && !expected && !(readFailed(q) && elderVisitStarted(bookingStatus))) return null;

  if (q.isLoading) {
    return (
      <View style={customerStyle.card} accessibilityState={{ busy: true }}>
        <Text tone="muted">{t("common.loading")}</Text>
      </View>
    );
  }
  if (readFailed(q)) {
    return (
      <View style={customerStyle.card}>
        <Text tone="danger">{t("elderVisitReport.loadError")}</Text>
        <Button variant="ghost" label={t("common.tryAgain")} onPress={() => void q.refetch()} />
      </View>
    );
  }

  const report = q.data;
  const showForm = isProvider && (!report || editing);

  return (
    <View style={customerStyle.card} testID="elder-visit-report-section">
      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
        <ClipboardList size={20} color={colors.brand} />
        <Text weight="heavy" size="lg" style={{ flex: 1 }}>
          {t(showForm ? (report ? "elderVisitReport.editTitle" : "elderVisitReport.writeTitle") : "elderVisitReport.viewTitle")}
        </Text>
        {isProvider && report && !editing ? (
          <Button
            variant="ghost"
            icon={<Pencil size={18} color={colors.brand} />}
            label={t("common.edit")}
            onPress={() => setEditing(true)}
          />
        ) : null}
      </View>

      {showForm ? (
        <View style={{ gap: space.md }}>
          <Field
            label={t("elderVisitReport.bpSys")}
            value={draft.blood_pressure_systolic}
            keyboardType="number-pad"
            onChangeText={(v) => setDraft((d) => ({ ...d, blood_pressure_systolic: v }))}
          />
          <Field
            label={t("elderVisitReport.bpDia")}
            value={draft.blood_pressure_diastolic}
            keyboardType="number-pad"
            onChangeText={(v) => setDraft((d) => ({ ...d, blood_pressure_diastolic: v }))}
          />
          <Field
            label={t("elderVisitReport.sugar")}
            value={draft.blood_sugar}
            keyboardType="decimal-pad"
            onChangeText={(v) => setDraft((d) => ({ ...d, blood_sugar: v }))}
          />
          <Field
            label={t("elderVisitReport.temp")}
            value={draft.temperature_c}
            keyboardType="decimal-pad"
            onChangeText={(v) => setDraft((d) => ({ ...d, temperature_c: v }))}
          />
          <Field
            label={t("elderVisitReport.pulse")}
            value={draft.pulse}
            keyboardType="number-pad"
            onChangeText={(v) => setDraft((d) => ({ ...d, pulse: v }))}
          />
          <Choices
            label={t("elderVisitReport.condition")}
            value={draft.general_condition}
            onChange={(v) =>
              setDraft((d) => ({
                ...d,
                general_condition: v as (typeof ELDER_VISIT_CONDITIONS)[number],
              }))
            }
            options={ELDER_VISIT_CONDITIONS.map((c) => ({
              value: c,
              label: t(`elderVisitReport.conditions.${c}`),
            }))}
          />
          <Field
            label={t("elderVisitReport.medsOther")}
            value={draft.medications_other}
            multiline
            onChangeText={(v) => setDraft((d) => ({ ...d, medications_other: v }))}
          />
          <Field
            label={t("elderVisitReport.notes")}
            value={draft.notes}
            multiline
            onChangeText={(v) => setDraft((d) => ({ ...d, notes: v }))}
          />
          <Button
            label={t("common.save")}
            loading={submit.isPending}
            onPress={() => {
              const err = validateElderVisitDraft(draft);
              if (err) {
                toast.show(t(err));
                return;
              }
              submit.mutate(draft, {
                onSuccess: () => {
                  setEditing(false);
                  toast.show(t("elderVisitReport.saved"));
                },
                onError: () => toast.show(t("elderVisitReport.saveError")),
              });
            }}
          />
        </View>
      ) : report ? (
        <ElderVisitReportBody report={report} />
      ) : (
        <Text tone="muted">{t("elderVisitReport.waiting")}</Text>
      )}
    </View>
  );
}

export function ElderVisitReportBody({ report }: { report: ElderVisitReport }) {
  const { t } = useTranslation();
  const rows: { label: string; value: string }[] = [];
  if (report.blood_pressure_systolic != null && report.blood_pressure_diastolic != null) {
    rows.push({
      label: t("elderVisitReport.bp"),
      value: `${report.blood_pressure_systolic}/${report.blood_pressure_diastolic}`,
    });
  }
  if (report.blood_sugar != null) rows.push({ label: t("elderVisitReport.sugar"), value: String(report.blood_sugar) });
  if (report.temperature_c != null) rows.push({ label: t("elderVisitReport.temp"), value: String(report.temperature_c) });
  if (report.pulse != null) rows.push({ label: t("elderVisitReport.pulse"), value: String(report.pulse) });
  rows.push({
    label: t("elderVisitReport.condition"),
    value: t(`elderVisitReport.conditions.${report.general_condition}`),
  });
  if (report.medications_other) {
    rows.push({ label: t("elderVisitReport.medsOther"), value: report.medications_other });
  }
  if (report.notes) rows.push({ label: t("elderVisitReport.notes"), value: report.notes });

  const urgent = report.general_condition === "needs_doctor";

  return (
    <View
      style={{
        gap: space.sm,
        ...(urgent
          ? {
              padding: space.sm,
              borderRadius: radius.md,
              borderWidth: 2,
              borderColor: colors.destructive,
              backgroundColor: colors.destructiveTint,
            }
          : {}),
      }}
    >
      {urgent ? (
        <Text weight="heavy" tone="danger">
          {t("elderVisitReport.conditions.needs_doctor")}
        </Text>
      ) : null}
      {rows.map((row) => (
        <View key={row.label} style={ui.priceRow}>
          <Text tone="muted" size="sm" style={{ flex: 1 }}>
            {row.label}
          </Text>
          <Text weight="bold" size="sm" style={{ flex: 1 }}>
            {row.value}
          </Text>
        </View>
      ))}
    </View>
  );
}