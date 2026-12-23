import { readFailed } from "@/lib/query/readPolicy";
import { createFileRoute } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { QueryError } from "@/components/famio/QueryError";
import { OnlineProviderLessonSettings } from "@/components/online/OnlineProviderLessonSettings";
import { useMyProvider } from "@/lib/db/provider-queries";
import {
  useOnlineSettingsCapabilities,
  useOnlineSettingsServices,
} from "@/lib/db/online-lesson-settings-queries";
import { requireOnlineWebSession } from "@/lib/web/onlineWebSession";

export const Route = createFileRoute("/online/provider/settings")({
  beforeLoad: async ({ location }) => {
    await requireOnlineWebSession(location.href);
  },
  component: OnlineProviderSettings,
});

function OnlineProviderSettings() {
  const { t } = useTranslation();
  const providerQ = useMyProvider();
  const provider = providerQ.data;
  const servicesQ = useOnlineSettingsServices(provider?.id);
  const capsQ = useOnlineSettingsCapabilities(provider?.id);

  if (providerQ.isLoading) {
    return <p className="text-pro-14 text-muted-foreground">{t("common.loading")}</p>;
  }
  if (readFailed(providerQ)) return <QueryError onRetry={() => void providerQ.refetch()} />;
  if (!provider?.id) {
    return (
      <div className="rounded-3xl bg-white p-8 shadow-sm">
        <p className="text-pro-15 text-muted-foreground">
          {t("onlineWeb.providerRequests.noProvider")}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <header className="rounded-3xl bg-white p-8 shadow-sm">
        <h1 className="text-pro-22 font-extrabold">{t("pro.onlineLessons.title")}</h1>
        <p className="mt-3 text-pro-15 text-muted-foreground">{t("pro.onlineLessons.helpBody")}</p>
      </header>
      {readFailed(servicesQ) || readFailed(capsQ) ? (
        <QueryError
          onRetry={() => {
            void servicesQ.refetch();
            void capsQ.refetch();
          }}
        />
      ) : servicesQ.isLoading || capsQ.isLoading ? (
        <p className="text-pro-14 text-muted-foreground">{t("common.loading")}</p>
      ) : (
        <OnlineProviderLessonSettings
          providerId={provider.id}
          isVerified={!!provider.is_verified}
          isApproved={provider.onboarding_status === "APPROVED"}
          offeringMode={provider.offering_mode}
          services={servicesQ.data ?? []}
          capabilities={capsQ.data ?? []}
        />
      )}
    </div>
  );
}
