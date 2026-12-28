import { AdminCustomerNotes } from "@/components/admin/AdminCustomerNotes";
import { AdminElderCareDetails } from "@/components/admin/AdminElderCareDetails";
import type { BookingElderEmbed } from "@/lib/booking/elderBookingEmbed";

export function AdminBookingNotesSection({
  booking,
}: {
  booking: {
    notes?: string | null;
    service?: { category?: { slug?: string } } | null;
    elder_care_details?: unknown;
    caregiver_gender_preference?: string | null;
    elder?: BookingElderEmbed | null;
  };
}) {
  const isElderCare = booking.service?.category?.slug === "elderly-care";
  if (isElderCare) {
    return (
      <AdminElderCareDetails
        details={booking.elder_care_details}
        caregiverGenderPreference={booking.caregiver_gender_preference}
        elder={booking.elder}
        bookingNotes={booking.notes}
      />
    );
  }
  return <AdminCustomerNotes notes={booking.notes} />;
}
