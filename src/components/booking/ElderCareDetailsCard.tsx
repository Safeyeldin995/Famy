import { useTranslation } from "react-i18next";
import { HeartHandshake } from "lucide-react";
import { ElderCareSnapshotBody } from "@/components/booking/ElderCareSnapshotBody";
import { parseBookingElderEmbed, type BookingElderEmbed } from "@/lib/booking/elderBookingEmbed";
import { parseStoredElderCareDetails } from "@/lib/booking/elderCareDetails";

export function ElderCareDetailsCard({
  details,
  caregiverGenderPreference,
  elder,
  status,
  bookingNotes,
}: {
  details: unknown;
  caregiverGenderPreference?: string | null;
  elder: BookingElderEmbed | null;
  status: string;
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
    <div className="space-y-2 rounded-xl border border-border/60 bg-surface p-3 text-xs">
      <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-muted-foreground">
        <HeartHandshake className="h-4 w-4 text-brand-text" aria-hidden />
        {t("elderCareBooking.detailsTitle")}
      </p>
      <ElderCareSnapshotBody
        className="space-y-0.5"
        input={{
          details,
          caregiverGenderPreference: showGender ? caregiverGenderPreference : null,
          elder,
          status,
          bookingNotes,
          showPendingPlaceholder: true,
        }}
      />
    </div>
  );
}

export function elderEmbedFromBooking(booking: { elder?: unknown } | null | undefined) {
  return parseBookingElderEmbed(booking?.elder);
}
