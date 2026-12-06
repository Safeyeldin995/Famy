import { memberAgeTranslation } from "../familyMemberAge";
import { joinUiParts } from "../format/uiJoin";
import {
  elderCareAddressAccessLines,
  parseStoredElderCareDetails,
} from "./elderCareDetails";
import {
  formatBookingElderConditions,
  type BookingElderEmbed,
} from "./elderBookingEmbed";

/** Dependency-free translate hook; web and mobile pass react-i18next `t`. */
export type ElderCareSnapshotTranslate = (
  key: string,
  options?: { count?: number; value?: string; defaultValue?: string },
) => string;

export type ElderCareSnapshotDisplayRow =
  | { key: string; type: "title"; text: string }
  | { key: string; type: "message"; text: string }
  | { key: string; type: "inline"; text: string }
  | { key: string; type: "pair"; label: string; value: string };

export type ElderCareSnapshotDisplayInput = {
  details: unknown;
  caregiverGenderPreference?: string | null;
  elder: BookingElderEmbed | null;
  status: string;
  bookingNotes?: string | null;
  /** Provider/customer cards hide health data until the booking leaves pending. */
  showPendingPlaceholder?: boolean;
};

export type ElderCareSnapshotDisplayContext = {
  t: ElderCareSnapshotTranslate;
  language: string;
  formatPhone?: (phone: string) => string;
};

function translatedTasks(
  taskKeys: string[] | null | undefined,
  t: ElderCareSnapshotTranslate,
  language: string,
): string {
  if (!taskKeys?.length) return "";
  return joinUiParts(
    taskKeys.map((k) => t(`elderCareBooking.tasks.${k}`)),
    language,
  );
}

function contactLine(
  parts: Array<string | null | undefined>,
  language: string,
): string | null {
  const value = joinUiParts(parts.filter((p): p is string => !!p?.trim()), language);
  return value.trim() ? value : null;
}

/** Ordered elder-care snapshot fields for provider, admin, and customer booking views. */
export function buildElderCareSnapshotDisplayRows(
  input: ElderCareSnapshotDisplayInput,
  ctx: ElderCareSnapshotDisplayContext,
): ElderCareSnapshotDisplayRow[] {
  const { t, language, formatPhone = (p) => p } = ctx;
  const parsed = parseStoredElderCareDetails(input.details);
  const rows: ElderCareSnapshotDisplayRow[] = [];
  const elder = input.elder;

  if (elder) {
    const agePart = elder.date_of_birth
      ? t(memberAgeTranslation(elder.date_of_birth).key, {
          count: memberAgeTranslation(elder.date_of_birth).count,
        })
      : "";
    const title = joinUiParts(
      [elder.full_name ?? "", agePart].filter(Boolean),
      language,
    );
    if (title) rows.push({ key: "nameAge", type: "title", text: title });

    if (elder.elder_mobility) {
      rows.push({
        key: "mobility",
        type: "inline",
        text: t("elderCareBooking.mobilityLine", {
          value: t(`familyMembers.elderMobilityLevels.${elder.elder_mobility}`),
        }),
      });
    }

    const conditions = formatBookingElderConditions(elder.elder_conditions, language);
    if (conditions) {
      rows.push({
        key: "conditions",
        type: "inline",
        text: t("elderCareBooking.conditionsLine", { value: conditions }),
      });
    }

    if (elder.medications?.trim()) {
      rows.push({
        key: "medications",
        type: "inline",
        text: t("elderCareBooking.medicationsLine", { value: elder.medications.trim() }),
      });
    }

    if (elder.allergies?.trim()) {
      rows.push({
        key: "allergies",
        type: "inline",
        text: t("babysittingBooking.allergies", { value: elder.allergies.trim() }),
      });
    }

    if (elder.medical_notes?.trim()) {
      rows.push({
        key: "medicalNotes",
        type: "inline",
        text: t("babysittingBooking.medical", { value: elder.medical_notes.trim() }),
      });
    }

    const doctor = contactLine(
      [elder.doctor_name, elder.doctor_phone ? formatPhone(elder.doctor_phone) : null],
      language,
    );
    if (doctor) {
      rows.push({
        key: "doctor",
        type: "inline",
        text: t("elderCareBooking.doctorLine", { value: doctor }),
      });
    }

    const emergency = contactLine(
      [
        elder.emergency_contact_name,
        elder.emergency_contact_phone ? formatPhone(elder.emergency_contact_phone) : null,
      ],
      language,
    );
    if (emergency) {
      rows.push({
        key: "emergency",
        type: "inline",
        text: t("babysittingBooking.emergency", { value: emergency }),
      });
    }
  } else if (input.showPendingPlaceholder && input.status === "pending") {
    rows.push({
      key: "pending",
      type: "message",
      text: t("elderCareBooking.namesAfterConfirm"),
    });
  }

  const gender = input.caregiverGenderPreference
    ? t(`elderCareBooking.caregiverGender.${input.caregiverGenderPreference}`)
    : "";
  if (gender) {
    rows.push({
      key: "caregiverGender",
      type: "pair",
      label: t("elderCareBooking.caregiverGenderTitle"),
      value: gender,
    });
  }

  const tasks = translatedTasks(parsed?.tasks ?? null, t, language);
  if (tasks) {
    rows.push({
      key: "tasks",
      type: "pair",
      label: t("elderCareBooking.tasksTitle"),
      value: tasks,
    });
  }

  const home = parsed?.home_presence
    ? t(`babysittingBooking.home.${parsed.home_presence}`)
    : "";
  if (home) {
    rows.push({
      key: "homePresence",
      type: "pair",
      label: t("elderCareBooking.homeTitle"),
      value: home,
    });
  }

  for (const line of elderCareAddressAccessLines(parsed?.address_access)) {
    rows.push({
      key: `access-${line.labelKey}`,
      type: "pair",
      label: t(line.labelKey),
      value: line.value ?? t(line.valueKey!),
    });
  }

  if (input.bookingNotes?.trim()) {
    rows.push({
      key: "bookingNotes",
      type: "pair",
      label: t("pro.booking.customerNotes"),
      value: input.bookingNotes.trim(),
    });
  }

  return rows;
}

export function elderCareSnapshotRenderedText(rows: ElderCareSnapshotDisplayRow[]): string {
  return rows
    .map((row) => {
      switch (row.type) {
        case "title":
        case "message":
        case "inline":
          return row.text;
        case "pair":
          return `${row.label}: ${row.value}`;
      }
    })
    .join("\n");
}