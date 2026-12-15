import { ProviderPendingHome } from "@/components/provider/ProviderPendingHome";
import { ProviderHomeStates } from "@/components/provider/ProviderHomeStates";
import { proState, visibilityModel } from "@/lib/provider/proHomeModel";
import { isPreviewRoute, PREVIEW_NOW_ISO } from "@/lib/preview/constants";
import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { QueryError } from "@/components/famio/QueryError";
import { ProviderShell } from "@/components/famio/ProviderShell";
import { useLang } from "@/components/famio/LanguageToggle";
import {
  useMyProvider,
  useProviderBookings,
  useProviderEarnings,
  useMyMarketplaceEligibility,
  useMyProviderZones,
} from "@/lib/db/provider-queries";
import { BOOKING_ACTIVE_STATUSES } from "@/lib/utils";

export const Route = createFileRoute("/pro/")({ component: ProDashboard });

function ProDashboard() {
  const lang = useLang();
  const p = useMyProvider();
  const provider = p.data as any;
  const bookingsQ = useProviderBookings(provider?.id);
  const earningsQ = useProviderEarnings(provider?.id);
  const eligibilityQ = useMyMarketplaceEligibility(provider?.id);
  const zonesQ = useMyProviderZones(provider?.id);
  const preview = useRouterState({ select: (state) => isPreviewRoute(state.location.pathname) });
  const state = preview && !provider ? "approved" : proState(provider?.onboarding_status);

  if (!preview && (state === "review" || state === "changes")) {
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
  const today = preview ? new Date(PREVIEW_NOW_ISO) : new Date();
  const upcoming = all
    .filter((b) => BOOKING_ACTIVE_STATUSES.includes(b.status) && new Date(b.start_at) >= new Date(today.toDateString()))
    .sort((a, b) => +new Date(a.start_at) - +new Date(b.start_at))
    .slice(0, 2);
  const request = all
    .filter((b) => b.status === "pending")
    .sort((a, b) => +new Date(b.created_at ?? b.start_at) - +new Date(a.created_at ?? a.start_at))[0];
  const model = visibilityModel((eligibilityQ.data ?? []) as any[], {
    zoneCount: zonesQ.data?.length ?? 0,
    vacation: !!provider?.vacation_mode,
    lang,
  });
  const name = provider?.profile?.full_name || provider?.name || "";
  const loadError = state === "approved" && eligibilityQ.isError;
  const ready = !p.isLoading && (state !== "approved" || eligibilityQ.isSuccess);
  return (
    <ProviderShell>
      {loadError ? (
        <div className="px-5 pt-5"><QueryError onRetry={() => void eligibilityQ.refetch()} /></div>
      ) : ready ? (
        <ProviderHomeStates
          state={state === "review" || state === "changes" ? "approved" : state}
          name={name}
          avatarUrl={provider?.profile?.avatar_url}
          visibleCount={model.visibleCount}
          groups={model.groups}
          request={request}
          upcoming={upcoming}
          bookingsError={bookingsQ.isError}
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
