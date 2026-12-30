import { hasAnswer, readFailed } from "@/lib/query/readPolicy";
import { ProviderPendingHome } from "@/components/provider/ProviderPendingHome";
import { ProviderHomeStates } from "@/components/provider/ProviderHomeStates";
import { proState, visibilityModel } from "@/lib/provider/proHomeModel";
import { pendingTeachingServiceIds } from "@/lib/provider/pendingTeachingServices";
import { createFileRoute } from "@tanstack/react-router";
import { QueryError } from "@/components/famio/QueryError";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { useLang } from "@/components/famio/LanguageToggle";
import {
  useMyProvider,
  useMyProviderServices,
  useProviderBookings,
  useProviderEarnings,
  useMyMarketplaceEligibility,
  useMyProviderZones,
} from "@/lib/db/provider-queries";
import { useMyTeachingCapabilities } from "@/lib/db/teaching-queries";
import { dashboardUpcomingBookings } from "@/lib/provider/providerWorkHelpers";
import { BOOKING_ACTIVE_STATUSES } from "@/lib/utils";
import { useBookingExpirySettings } from "@/lib/db/settings-queries";
import { useMemo } from "react";

export const Route = createFileRoute("/pro/")({ component: ProDashboard });

function ProDashboard() {
  const lang = useLang();
  const p = useMyProvider();
  const provider = p.data as any;
  const bookingsQ = useProviderBookings(provider?.id);
  const earningsQ = useProviderEarnings(provider?.id);
  const eligibilityQ = useMyMarketplaceEligibility(provider?.id);
  const zonesQ = useMyProviderZones(provider?.id);
  const teachingQ = useMyTeachingCapabilities(provider?.id);
  const providerServicesQ = useMyProviderServices(provider?.id);
  const expiryQ = useBookingExpirySettings();
  const pendingTeaching = useMemo(
    () =>
      pendingTeachingServiceIds(
        teachingQ.data ?? [],
        (providerServicesQ.data ?? []).map(
          (row: {
            service_id: string;
            service?: { minimum_price?: number | null; maximum_price?: number | null } | null;
          }) => ({
            id: row.service_id,
            minimum_price: row.service?.minimum_price,
            maximum_price: row.service?.maximum_price,
          }),
        ),
      ),
    [teachingQ.data, providerServicesQ.data],
  );
  const state = proState(provider?.onboarding_status);

  if (state === "review" || state === "changes") {
    return (
      <ProviderShell>
        <ProviderPendingHome
          providerId={provider?.id}
          changesRequested={state === "changes"}
          reviewReason={provider?.review_reason_public}
          reviewCode={provider?.review_reason_code}
        />
      </ProviderShell>
    );
  }

  const all = (bookingsQ.data ?? []) as any[];
  const today = new Date();
  const upcoming = dashboardUpcomingBookings(
    all.filter((x) => BOOKING_ACTIVE_STATUSES.includes(x.status)),
    today,
    2,
  );
  const request = all
    .filter((b) => b.status === "pending")
    .sort(
      (a, b) => +new Date(b.created_at ?? b.start_at) - +new Date(a.created_at ?? a.start_at),
    )[0];
  const model = visibilityModel((eligibilityQ.data ?? []) as any[], {
    zoneCount: zonesQ.data?.length ?? 0,
    vacation: !!provider?.vacation_mode,
    lang,
    offeringMode: provider?.offering_mode,
    pendingTeaching,
  });
  const name = provider?.profile?.full_name || provider?.name || "";
  const loadError = state === "approved" && readFailed(eligibilityQ);
  const ready = !p.isLoading && (state !== "approved" || hasAnswer(eligibilityQ));
  return (
    <ProviderShell>
      {loadError ? (
        <div className="px-5 pt-5">
          <QueryError onRetry={() => void eligibilityQ.refetch()} />
        </div>
      ) : ready ? (
        <ProviderHomeStates
          state={state}
          name={name}
          avatarUrl={provider?.profile?.avatar_url}
          visibleCount={model.visibleCount}
          headlineKey={model.headlineKey}
          groups={model.groups}
          paymentDeadlineSettings={expiryQ.data}
          request={request}
          upcoming={upcoming}
          bookingsError={readFailed(bookingsQ)}
          onRetry={() => void bookingsQ.refetch()}
          monthNet={earningsQ.data?.mtd.net ?? 0}
          lang={lang}
          reason={provider?.review_reason_public}
          vacation={!!provider?.vacation_mode}
        />
      ) : null}
    </ProviderShell>
  );
}
