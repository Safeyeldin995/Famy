import { createFileRoute, useRouterState } from "@tanstack/react-router";
import { OnlineWebSignIn } from "@/components/online/OnlineWebSignIn";
import { onlineLoginMethodHref } from "@/lib/web/onlineLoginMethodHref";
import { siteHeadPrivate, siteLanguage } from "@/lib/site/seo";

export const Route = createFileRoute("/online/login")({
  head: ({ matches }) =>
    siteHeadPrivate(
      "/online/login",
      {
        ar: {
          title: "تسجيل الدخول | حصص أونلاين",
          description: "سجل الدخول لحجز حصص أونلاين على فامي",
        },
        en: {
          title: "Sign in | Online lessons",
          description: "Sign in to book online lessons on Famy",
        },
      },
      siteLanguage(matches),
    ),
  validateSearch: (
    search: Record<string, unknown> = {},
  ): { returnTo?: string; as?: "tutor"; method?: "email"; phone?: string } => ({
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
    as: search.as === "tutor" ? "tutor" : undefined,
    method: search.method === "email" ? "email" : undefined,
    phone: typeof search.phone === "string" ? search.phone : undefined,
  }),
  component: OnlineWebSignInRoute,
});

function OnlineWebSignInRoute() {
  const { returnTo, as, method, phone } = Route.useSearch();
  const searchStr = useRouterState({ select: (s) => s.location.searchStr });
  return (
    <OnlineWebSignIn
      key={as ?? "student"}
      returnTo={returnTo ?? "/online"}
      audience={as === "tutor" ? "tutor" : "student"}
      initialMethod={method === "email" ? "email" : "phone"}
      initialPhone={phone}
      methodHref={(m) => onlineLoginMethodHref(searchStr, m)}
      onMethodChange={(m) => {
        // Only mirror the choice in the address bar (refresh keeps it). Every
        // other param (lang, returnTo, as) stays as it is.
        if (typeof window !== "undefined") {
          window.history.replaceState(window.history.state, "", onlineLoginMethodHref(window.location.search, m));
        }
      }}
    />
  );
}
