import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { HeartHandshake } from "lucide-react-native";
import { Text } from "@/ui/Text";
import { colors, space } from "@/ui/theme";
import { formatEgyptPhoneInternationalDisplay } from "@shared/otp/normalizePhone";
import { proCard } from "./cards";
import { hasElderCareDetailsToShow } from "@/lib/elderCareDetailsGuard";
import { parseStoredElderCareDetails } from "@shared/booking/elderCareDetails";
import type { BookingElderEmbed } from "@shared/booking/elderBookingEmbed";
import {
  buildElderCareSnapshotDisplayRows,
  type ElderCareSnapshotDisplayRow,
} from "@shared/booking/elderCareSnapshotDisplay";

function SnapshotRow({ row }: { row: ElderCareSnapshotDisplayRow }) {
  switch (row.type) {
    case "title":
      return <Text weight="bold">{row.text}</Text>;
    case "message":
      return (
        <Text size="sm" tone="muted">
          {row.text}
        </Text>
      );
    case "inline":
      return <Text size="sm">{row.text}</Text>;
    case "pair":
      return (
        <View style={proCard.row}>
          <Text tone="muted" size="sm" style={{ flex: 1 }}>
            {row.label}
          </Text>
          <Text weight="bold" size="sm" style={{ flex: 1 }}>
            {row.value}
          </Text>
        </View>
      );
  }
}

export function ElderCareDetailsCard({
  details,
  caregiverGenderPreference,
  elder,
  status,
  categorySlug,
  bookingNotes,
}: {
  details: unknown;
  caregiverGenderPreference?: string | null;
  elder: BookingElderEmbed | null | undefined;
  status: string;
  categorySlug?: string | null;
  bookingNotes?: string | null;
}) {
  const { t, i18n } = useTranslation();
  const parsed = parseStoredElderCareDetails(details);
  if (
    !hasElderCareDetailsToShow({
      categorySlug,
      hasParsedDetails: Boolean(parsed),
      hasElder: Boolean(elder),
      caregiverGenderPreference,
    })
  )
    return null;

  const rows = buildElderCareSnapshotDisplayRows(
    {
      details,
      caregiverGenderPreference,
      elder: elder ?? null,
      status,
      bookingNotes,
      showPendingPlaceholder: true,
    },
    {
      t,
      language: i18n.language,
      formatPhone: formatEgyptPhoneInternationalDisplay,
    },
  );

  const elderKeys = new Set([
    "nameAge",
    "mobility",
    "conditions",
    "medications",
    "allergies",
    "medicalNotes",
    "doctor",
    "emergency",
    "pending",
  ]);
  const elderRows = rows.filter((r) => elderKeys.has(r.key));
  const restRows = rows.filter((r) => !elderKeys.has(r.key));

  return (
    <View style={{ gap: space.sm }} nativeID="pro-elder-care-details">
      <View style={proCard.row}>
        <HeartHandshake size={16} color={colors.brand} />
        <Text weight="bold" style={{ flex: 1 }}>
          {t("elderCareBooking.detailsTitle")}
        </Text>
      </View>
      {elderRows.length ? (
        <View
          style={{
            gap: 4,
            paddingVertical: space.xs,
            borderTopWidth: 1,
            borderTopColor: colors.border,
          }}
        >
          {elderRows.map((row) => (
            <SnapshotRow key={row.key} row={row} />
          ))}
        </View>
      ) : null}
      {restRows.map((row) => (
        <SnapshotRow key={row.key} row={row} />
      ))}
    </View>
  );
}