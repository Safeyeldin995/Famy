import { readFailed } from "@/lib/query/readPolicy";
import { useAdminAccountRedirect } from "@/lib/auth/adminAccountGuard";
import { providerEntryRedirect } from "@/lib/provider/changesHomeModel";
import { createFileRoute, Outlet, useNavigate, Link, useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { supabase } from "@/integrations/supabase/client";
import { useMyProvider, useMyRole } from "@/lib/db/provider-queries";
import { useMyPushSubscriptions } from "@/lib/db/queries";
import { PushEnablePrompt } from "@/components/famio/PushEnablePrompt";
import { shouldOfferPushPrompt } from "@/lib/push-prompt";
import { QueryError } from "@/components/famio/QueryError";
import { ProviderDesktopFrame } from "@/components/famio/ProviderShell";
import { FamyWordmark } from "@/components/famio/FamyWordmark";
import { Loader2 } from "lucide-react";
import { useRequireAuth } from "@/lib/auth/useRequireAuth";

export const Route = createFileRoute("/pro")({ component: ProviderLayout });

function ProviderLayout() {
  const { blocking: adminBlocking } = useAdminAccountRedirect();
  const auth = useRequireAuth();
  const { t } = useTranslation();
  const nav = useNavigate();
  const role = useMyRole();
  const provider = useMyProvider();
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const devicesQ = useMyPushSubscriptions();
  const [pushPromptOpen, setPushPromptOpen] = useState(false);

  const onApply = pathname.startsWith("/pro/apply");
  const onOnboarding = pathname.startsWith("/pro/onboarding") || onApply;
  const onboardingStatus = (provider.data as any)?.onboarding_status as string | undefined;

  useEffect(() => {
    if (role.isLoading || provider.isLoading) return;
    if (readFailed(role) || readFailed(provider) || onApply) return;
    const target = providerEntryRedirect(role.data, !!provider.data, onboardingStatus, pathname);
    if (target) nav({ to: target, replace: true });
  }, [
    role.isLoading,
    provider.isLoading,
    provider.data,
    role.data,
    readFailed(role),
    readFailed(provider),
    onboardingStatus,
    onOnboarding,
    onApply,
    pathname,
    nav,
  ]);

  useEffect(() => {
    if (onOnboarding || role.isLoading || provider.isLoading || !provider.data) return;
    if (onboardingStatus !== "APPROVED") return;
    if (devicesQ.isLoading) return;
    const hasDevice = (devicesQ.data ?? []).length > 0;
    if (shouldOfferPushPrompt("provider", { hasDeviceSubscription: hasDevice })) {
      setPushPromptOpen(true);
    }
  }, [
    onOnboarding,
    role.isLoading,
    provider.isLoading,
    provider.data,
    onboardingStatus,
    devicesQ.isLoading,
    devicesQ.data,
  ]);

  // Signed-out visitors go to /login (useRequireAuth); never render the gateway or Outlet for them.
  if (auth.checking || adminBlocking || role.isLoading || provider.isLoading) {
    return (
      <div className="pro-surface min-h-dvh w-full bg-[#F7F5F8]">
        <div className="grid min-h-dvh place-items-center px-8">
          <Loader2 className="h-8 w-8 animate-spin text-brand-text" aria-hidden="true" />
        </div>
      </div>
    );
  }

  if (readFailed(role)) {
    return (
      <div className="pro-surface min-h-dvh w-full bg-[#F7F5F8]">
        <QueryError onRetry={() => role.refetch()} />
      </div>
    );
  }

  if (readFailed(provider)) {
    return (
      <div className="pro-surface min-h-dvh w-full bg-[#F7F5F8]">
        <QueryError onRetry={() => provider.refetch()} />
      </div>
    );
  }

  // A customer account cannot apply as a provider: show a short message, not the apply flow.
  if (role.data === "customer") {
    return (
      <div className="pro-surface min-h-dvh w-full bg-[#F7F5F8]">
        <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-8 text-center">
          <p className="text-sm font-bold text-foreground">{t("pro.gateway.customerAccount")}</p>
          <Link
            to={"/home" as "/home"}
            className="focus-ring inline-flex min-h-11 items-center text-sm font-extrabold text-brand-text"
          >
            {t("pro.gateway.backCustomer")}
          </Link>
        </div>
      </div>
    );
  }

  if (!provider.data && !onOnboarding) {
    return (
      <div className="pro-surface min-h-dvh w-full bg-[#F7F5F8]">
        <div className="flex min-h-dvh flex-col items-center justify-center gap-5 px-8 text-center">
          <div className="brand-hero flex w-full max-w-xs flex-col items-center rounded-[1.75rem] px-6 py-8">
            <FamyWordmark size="compact" variant="white" />
          </div>
          <h1 className="text-2xl font-extrabold text-foreground">{t("pro.gateway.title")}</h1>
          <p className="text-sm font-medium text-muted-foreground">{t("pro.gateway.body")}</p>
          <Link
            to="/pro/apply"
            className="focus-ring tap-scale mt-2 inline-flex h-12 w-full max-w-xs items-center justify-center rounded-2xl bg-brand text-sm font-extrabold text-brand-foreground shadow-sm"
          >
            {t("pro.gateway.become")}
          </Link>
          <Link
            to={"/home" as "/home"}
            className="text-xs font-semibold text-muted-foreground"
          >
            {t("pro.gateway.backCustomer")}
          </Link>
        </div>
      </div>
    );
  }

  // The application has its own split layout (form column and plum panel); no phone frame or side nav.
  const applying = /^\/(preview\/)?pro\/apply\/?$/.test(pathname);
  return (
    <>
      {applying ? (
        <Outlet />
      ) : (
        <ProviderDesktopFrame>
          <Outlet />
        </ProviderDesktopFrame>
      )}
      <PushEnablePrompt
        open={pushPromptOpen}
        audience="provider"
        onOpenChange={setPushPromptOpen}
      />
    </>
  );
}
