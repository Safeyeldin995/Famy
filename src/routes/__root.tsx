import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/sonner";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useNavigate,
  HeadContent,
  Scripts,
  redirect,
} from "@tanstack/react-router";
import { isWebSurfacePathAllowed, normalizeWebPathname } from "@/lib/web/webSurface";
import { webPathForAppLink } from "@/lib/web/openInApp";

function previewRoutesEnabledForWebSurface(): boolean {
  if (import.meta.env.SSR) {
    return process.env.PREVIEW_ROUTES_ENABLED === "true";
  }
  return import.meta.env.VITE_PREVIEW_ROUTES_ENABLED === "true";
}
import { useEffect, useState, useCallback, Fragment, type ReactNode } from "react";
import { createSessionQueryIsolation } from "@/lib/auth/sessionQueryIsolation";

import appCss from "../styles.css?url";
import { reportLovableError } from "../lib/lovable-error-reporting";
import { LanguageProvider } from "../lib/i18n/LanguageProvider";
import { getInitialLanguage } from "../lib/i18n/language.functions";
import { supabase } from "../integrations/supabase/client";
import i18n from "../lib/i18n";
import { startProfileLocaleSync } from "../lib/i18n/syncProfileLocale";
import { ClientErrorMonitoringBridge } from "../components/ClientErrorMonitoringBridge";
import { SuppressHostedDevOverlays } from "../components/site/SuppressHostedDevOverlays";
import { initSentryClient } from "../lib/sentry/client";

import { useTranslation } from "react-i18next";

function NotFoundComponent() {
  const { t } = useTranslation();
  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-2 px-6">
      <div className="text-center">
        <div className="mx-auto grid h-20 w-20 place-items-center rounded-3xl bg-navy text-navy-foreground text-3xl font-extrabold">F</div>
        <h1 className="mt-6 text-2xl font-bold text-foreground">{t("common.pageNotFound")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("common.pageNotFoundBody")}</p>
        <Link
          to="/"
          className="mt-6 inline-flex h-12 items-center justify-center rounded-2xl bg-navy px-6 text-sm font-semibold text-navy-foreground"
        >
          {t("common.backHome")}
        </Link>
      </div>
    </div>
  );
}

function ErrorComponent({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const { t } = useTranslation();
  useEffect(() => {
    reportLovableError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-surface-2 px-6">
      <div className="text-center">
        <h1 className="text-xl font-bold text-foreground">{t("common.somethingWentWrong")}</h1>
        <p className="mt-2 text-sm text-muted-foreground">{t("common.tryAgainSoon")}</p>
        <button
          onClick={() => { router.invalidate(); reset(); }}
          className="mt-6 inline-flex h-12 items-center justify-center rounded-2xl bg-navy px-6 text-sm font-semibold text-navy-foreground"
        >
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  beforeLoad: ({ location }) => {
    const previewRoutesEnabled = previewRoutesEnabledForWebSurface();
    if (
      !isWebSurfacePathAllowed(location.pathname, location.search, { previewRoutesEnabled })
    ) {
      // Links from emails and notifications (#717): bookings open the lesson page,
      // the wallet opens /online/wallet and app-only screens open the app page.
      const pathname = normalizeWebPathname(location.pathname);
      const target = webPathForAppLink(
        location.href.startsWith("/") ? location.href : pathname,
      );
      if (target && target !== "/" && target !== location.href) {
        const [to, query = ""] = target.split("?");
        throw redirect({
          to: to as never,
          search: Object.fromEntries(new URLSearchParams(query)) as never,
          replace: true,
          statusCode: 302,
        });
      }
      throw redirect({ to: "/", replace: true, statusCode: 302 });
    }
  },
  loader: async () => ({ language: await getInitialLanguage() }),
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover, maximum-scale=1" },
      { name: "theme-color", content: "#142B6F" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "mobile-web-app-capable", content: "yes" },
      { title: "Famy — Trusted help. Happy families." },
      { name: "description", content: "Famy connects modern families with trusted, verified household professionals in Egypt." },
      { property: "og:title", content: "Famy — Trusted help. Happy families." },
      { property: "og:description", content: "Famy connects modern families with trusted, verified household professionals in Egypt." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
      { name: "twitter:title", content: "Famy — Trusted help. Happy families." },
      { name: "twitter:description", content: "Famy connects modern families with trusted, verified household professionals in Egypt." },
      { property: "og:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/2ca0773f-3e87-4b1a-be08-0eb9219f0ad6" },
      { name: "twitter:image", content: "https://storage.googleapis.com/gpt-engineer-file-uploads/attachments/og-images/2ca0773f-3e87-4b1a-be08-0eb9219f0ad6" },
    ],
    links: [
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "stylesheet", href: "https://fonts.googleapis.com/css2?family=Manrope:wght@400;500;600;700;800&family=Almarai:wght@300;400;700;800&display=swap" },
      { rel: "stylesheet", href: appCss },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  const language = Route.useLoaderData()?.language ?? "en";
  return (
    <LanguageProvider initialLanguage={language}>
    <html lang={language} dir={language === "ar" ? "rtl" : "ltr"} data-lang={language}>
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
    </LanguageProvider>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [identityEpoch, setIdentityEpoch] = useState(0);
  const remountForIdentity = useCallback(() => setIdentityEpoch((epoch) => epoch + 1), []);
  useEffect(() => {
    initSentryClient();
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthCacheBridge onIdentityChange={remountForIdentity} />
      <Fragment key={identityEpoch}>
        <PushNavigationBridge />
        <ProfileLocaleBridge />
        <ClientErrorMonitoringBridge />
        <SuppressHostedDevOverlays />
        <Outlet />
        <div id="firebase-recaptcha" className="hidden" aria-hidden="true" />
        <Toaster />
      </Fragment>
    </QueryClientProvider>
  );
}

/**
 * Single global auth listener. Clears cached data and remounts query consumers
 * whenever identity changes, including external sign-out and account switches.
 */
function AuthCacheBridge({ onIdentityChange }: { onIdentityChange: () => void }) {
  const qc = useQueryClient();
  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange(
      createSessionQueryIsolation(qc, onIdentityChange),
    );
    return () => sub.subscription.unsubscribe();
  }, [qc, onIdentityChange]);
  return null;
}

/** Keeps profiles.locale in step with the app language so push notifications match it. */
function ProfileLocaleBridge() {
  useEffect(() => startProfileLocaleSync(supabase, i18n), []);
  return null;
}

/**
 * Fallback for notificationclick navigation: sw.js tries client.navigate()
 * first (works in Chromium), but Safari/Firefox service workers can't
 * navigate an existing client directly, so they postMessage the deep link
 * here instead and this does the router navigation.
 */
function PushNavigationBridge() {
  const nav = useNavigate();
  useEffect(() => {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const onMessage = (event: MessageEvent) => {
      if (event.data?.type === "famy-navigate" && typeof event.data.deepLink === "string") {
        nav({ to: event.data.deepLink as any });
      }
    };
    navigator.serviceWorker.addEventListener("message", onMessage);
    return () => navigator.serviceWorker.removeEventListener("message", onMessage);
  }, [nav]);
  return null;
}
