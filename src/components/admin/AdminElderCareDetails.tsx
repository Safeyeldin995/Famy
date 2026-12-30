import { useTranslation } from "react-i18next";
import { ElderCareSnapshotBody } from "@/components/booking/ElderCareSnapshotBody";
import { parseStoredElderCareDetails } from "@/lib/booking/elderCareDetails";
import type { BookingElderEmbed } from "@/lib/booking/elderBookingEmbed";

export function AdminElderCareDetails({
  details,
  caregiverGenderPreference,
  elder,
  bookingNotes,
}: {
  details: unknown;
  caregiverGenderPreference?: string | null;
  elder: BookingElderEmbed | null | undefined;
  bookingNotes?: string | null;
}) {
  const { t } = useTranslation();
  const parsed = parseStoredElderCareDetails(details);
  const showGender =
    caregiverGenderPreference &&
    caregiverGenderPreference !== "any" &&
    (caregiverGenderPreference === "male" || caregiverGenderPreference === "female");
  if (!parsed && !elder && !showGender && !bookingNotes?.trim()) return null;

  return (
    <div className="mb-3 space-y-2 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">
        {t("elderCareBooking.detailsTitle")}
      </p>
      <ElderCareSnapshotBody
        className="space-y-0.5"
        input={{
          details,
          caregiverGenderPreference: showGender ? caregiverGenderPreference : null,
          elder: elder ?? null,
          status: "confirmed",
          bookingNotes,
          showPendingPlaceholder: false,
        }}
      />
    </div>
  );
}
