export const ELDER_VISIT_CONDITIONS = ["stable", "needs_follow_up", "needs_doctor"] as const;
export type ElderVisitCondition = (typeof ELDER_VISIT_CONDITIONS)[number];

/** The nurse can still write or edit the report, so a missing one may yet come. */
export function elderVisitReportExpected(bookingStatus: string): boolean {
  return ["in_progress", "completion_requested", "completed"].includes(bookingStatus);
}

/** Before the visit there is no report to load or to miss. */
export function elderVisitStarted(bookingStatus: string): boolean {
  return !["pending", "confirmed", "on_the_way", "arrived", "arrival_confirmed"].includes(
    bookingStatus,
  );
}

export type ElderVisitReport = {
  id: string;
  booking_id: string;
  family_member_id: string | null;
  blood_pressure_systolic: number | null;
  blood_pressure_diastolic: number | null;
  blood_sugar: number | null;
  temperature_c: number | null;
  pulse: number | null;
  medications_given: unknown;
  medications_other: string | null;
  general_condition: ElderVisitCondition;
  notes: string | null;
  created_at: string;
  updated_at: string;
};

export type ElderVisitReportDraft = {
  blood_pressure_systolic: string;
  blood_pressure_diastolic: string;
  blood_sugar: string;
  temperature_c: string;
  pulse: string;
  medications_other: string;
  general_condition: ElderVisitCondition | "";
  notes: string;
};

export const emptyElderVisitDraft = (): ElderVisitReportDraft => ({
  blood_pressure_systolic: "",
  blood_pressure_diastolic: "",
  blood_sugar: "",
  temperature_c: "",
  pulse: "",
  medications_other: "",
  general_condition: "",
  notes: "",
});

export function elderVisitDraftFromReport(report: ElderVisitReport): ElderVisitReportDraft {
  return {
    blood_pressure_systolic:
      report.blood_pressure_systolic != null ? String(report.blood_pressure_systolic) : "",
    blood_pressure_diastolic:
      report.blood_pressure_diastolic != null ? String(report.blood_pressure_diastolic) : "",
    blood_sugar: report.blood_sugar != null ? String(report.blood_sugar) : "",
    temperature_c: report.temperature_c != null ? String(report.temperature_c) : "",
    pulse: report.pulse != null ? String(report.pulse) : "",
    medications_other: report.medications_other ?? "",
    general_condition: report.general_condition,
    notes: report.notes ?? "",
  };
}

export function parseOptionalInt(value: string, min: number, max: number): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

export function parseOptionalDecimal(value: string, min: number, max: number): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return Math.round(n * 100) / 100;
}

export function validateElderVisitDraft(draft: ElderVisitReportDraft): string | null {
  if (!draft.general_condition || !ELDER_VISIT_CONDITIONS.includes(draft.general_condition)) {
    return "elderVisitReport.conditionRequired";
  }
  if (draft.notes.length > 2000) return "elderVisitReport.notesTooLong";
  if (draft.medications_other.length > 1000) return "elderVisitReport.medsOtherTooLong";
  const bpSysFilled = !!draft.blood_pressure_systolic.trim();
  const bpDiaFilled = !!draft.blood_pressure_diastolic.trim();
  if (bpSysFilled !== bpDiaFilled) return "elderVisitReport.invalid.bpPair";
  const fields: { v: string; min: number; max: number; key: string }[] = [
    { v: draft.blood_pressure_systolic, min: 60, max: 260, key: "bpSys" },
    { v: draft.blood_pressure_diastolic, min: 30, max: 160, key: "bpDia" },
    { v: draft.pulse, min: 30, max: 220, key: "pulse" },
  ];
  for (const row of fields) {
    if (row.v.trim() && parseOptionalInt(row.v, row.min, row.max) == null) {
      return `elderVisitReport.invalid.${row.key}`;
    }
  }
  if (
    draft.blood_sugar.trim() &&
    parseOptionalDecimal(draft.blood_sugar, 20, 600) == null
  ) {
    return "elderVisitReport.invalid.sugar";
  }
  if (
    draft.temperature_c.trim() &&
    parseOptionalDecimal(draft.temperature_c, 34, 43) == null
  ) {
    return "elderVisitReport.invalid.temp";
  }
  return null;
}

type RpcClient = {
  rpc: (
    fn: string,
    args: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message: string } | null }>;
};

function asRpc(client: unknown): RpcClient {
  return client as RpcClient;
}

export async function fetchElderVisitReport(
  client: unknown,
  bookingId: string,
): Promise<ElderVisitReport | null> {
  const { data, error } = await asRpc(client).rpc("get_elder_visit_report", {
    p_booking_id: bookingId,
  });
  if (error) throw error;
  return data ? (data as ElderVisitReport) : null;
}

export async function submitElderVisitReport(
  client: unknown,
  bookingId: string,
  draft: ElderVisitReportDraft,
): Promise<string> {
  const err = validateElderVisitDraft(draft);
  if (err) throw new Error(err);
  const { data, error } = await asRpc(client).rpc("submit_elder_visit_report", {
    p_booking_id: bookingId,
    p_blood_pressure_systolic: parseOptionalInt(draft.blood_pressure_systolic, 60, 260),
    p_blood_pressure_diastolic: parseOptionalInt(draft.blood_pressure_diastolic, 30, 160),
    p_blood_sugar: parseOptionalDecimal(draft.blood_sugar, 20, 600),
    p_temperature_c: parseOptionalDecimal(draft.temperature_c, 34, 43),
    p_pulse: parseOptionalInt(draft.pulse, 30, 220),
    p_medications_given: [],
    p_medications_other: draft.medications_other.trim() || null,
    p_general_condition: draft.general_condition,
    p_notes: draft.notes.trim() || null,
  });
  if (error) throw error;
  return data as string;
}

export const elderVisitReportQueryKeys = {
  report: (bookingId: string) => ["elder-visit-report", bookingId] as const,
};