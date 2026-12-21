import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  useNavigate,
  HeadContent,
  Scripts,
  redirect,
  rootRouteId,
} from "@tanstack/react-router";
import { webEmailAuthEnabledFromEnv } from "@/lib/auth/emailAuthFlags";
import { isRetiredPreviewPath, isWebSurfacePathAllowed, normalizeWebPathname } from "@/lib/web/webSurface";
import { webPathForAppLink } from "@/lib/web/openInApp";
import { useCustomerWebAuthGate } from "@/lib/web/useCustomerWebAuthGate";
import { CustomerAreaRoleGuard } from "@/lib/web/CustomerAreaRoleGuard";

/** True when the URL matched a page route (not only the root, which means "no such page"). */
function matchesAppPage(matches: ReadonlyArray<{ routeId: string }>): boolean {
  return matches.some((match) => match.routeId !== rootRouteId);
}

import { lazy, Suspense, useEffect, useState, useCallback, Fragment, type ReactNode } from "react";
import { createSessionQueryIsolation } from "@/lib/auth/sessionQueryIsolation";

import appCss from "../styles.css?url";
// The two Arabic faces above the fold (body text and extra-bold headings).
import almaraiArabic400 from "../assets/fonts/almarai-400-arabic.woff2?url";
import almaraiArabic800 from "../assets/fonts/almarai-800-arabic.woff2?url";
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
import { SITE_SHARE_IMAGE } from "../lib/site/seo";

// The toast layer is only needed once something shows a toast, so it loads after hydration
// instead of travelling with the first page. sonner queues toasts raised before it mounts.
const LazyToaster = lazy(() =>
  import("@/components/ui/sonner").then((mod) => ({ default: mod.Toaster })),
);

function DeferredToaster() {
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  return ready ? (
    <Suspense fallback={null}>
      <LazyToaster />
    </Suspense>
  ) : null;
}

const ROOT_TITLE = "Famy | Quran, music, languages and babysitting in Egypt";
const ROOT_DESCRIPTION =
  "Famy connects families in Egypt with verified Quran teachers, language tutors, in-home music teachers and babysitters.";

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
  beforeLoad: ({ location, matches }) => {
    if (isRetiredPreviewPath(location.pathname)) {
      throw redirect({ to: "/", replace: true, statusCode: 302 });
    }
    const customerEmailAuthEnabled = webEmailAuthEnabledFromEnv();
    if (
      !isWebSurfacePathAllowed(location.pathname, location.search, {
        customerEmailAuthEnabled,
      })
    ) {
      // Links from emails and notifications (#717): bookings open the lesson page,
      // the wallet opens /online/wallet and the few app-only screens open the app page.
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
      // A URL that is no page at all (typo, dead link) falls through to the
      // router's not-found page (HTTP 404) instead of a silent jump to the
      // homepage, which search engines treat as a "soft 404".
      if (!matchesAppPage(matches)) return;
      // A real app page the website doesn't serve: the landing page explains how to get the app.
      throw redirect({ to: "/", replace: true, statusCode: 302 });
    }
  },
  loader: async ({ location }) => ({
    language: await getInitialLanguage({
      data: { requested: (location.search as Record<string, unknown> | undefined)?.lang },
    }),
  }),
  head: ({ loaderData }) => ({
    meta: [
      { charSet: "utf-8" },
      // No maximum-scale: people must be able to pinch-zoom (WCAG 1.4.4). Inputs are
      // at least 16px, so iOS does not zoom into them on focus.
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { name: "theme-color", content: "#142B6F" },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "mobile-web-app-capable", content: "yes" },
      // Fallbacks only: public pages set their own copy through siteHead().
      { title: ROOT_TITLE },
      { name: "description", content: ROOT_DESCRIPTION },
      { property: "og:title", content: ROOT_TITLE },
      { property: "og:description", content: ROOT_DESCRIPTION },
      { property: "og:type", content: "website" },
      { property: "og:image", content: SITE_SHARE_IMAGE },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: ROOT_TITLE },
      { name: "twitter:description", content: ROOT_DESCRIPTION },
      { name: "twitter:image", content: SITE_SHARE_IMAGE },
    ],
    // Fonts are self-hosted through styles.css (src/assets/fonts): same families and
    // weights as before, so the first paint waits on one same-origin stylesheet
    // instead of Google Fonts. On Arabic pages the critical files start at once.
    links: [
      ...(loaderData?.language === "en"
        ? []
        : [almaraiArabic400, almaraiArabic800].map((href) => ({
            rel: "preload",
            as: "font",
            type: "font/woff2",
            href,
            crossOrigin: "anonymous" as const,
          }))),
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

function CustomerWebAuthGate() {
  useCustomerWebAuthGate();
  return null;
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  const [identityEpoch, setIdentityEpoch] = useState(0);
  const remountForIdentity = useCallback(() => setIdentityEpoch((epoch) => epoch + 1), []);
  useEffect(() => {
    initSentryClient();
  }, []);
  useEffect(() => {
    // Marks the page as interactive once React owns it (child effects have run).
    document.documentElement.dataset.hydrated = "true";
  }, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AuthCacheBridge onIdentityChange={remountForIdentity} />
      <Fragment key={identityEpoch}>
        <PushNavigationBridge />
        <ProfileLocaleBridge />
        <ClientErrorMonitoringBridge />
        <SuppressHostedDevOverlays />
        <CustomerWebAuthGate />
        <CustomerAreaRoleGuard>
          <Outlet />
        </CustomerAreaRoleGuard>
        <div id="firebase-recaptcha" className="hidden" aria-hidden="true" />
        <DeferredToaster />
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
