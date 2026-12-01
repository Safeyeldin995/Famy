import { createFileRoute, useNavigate } from "@tanstack/react-router";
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
          description: "سجل دخولك لحجز حصص أونلاين على فامي",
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
  ): { returnTo?: string; as?: "tutor"; method?: "email" } => ({
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
    as: search.as === "tutor" ? "tutor" : undefined,
    method: search.method === "email" ? "email" : undefined,
  }),
  component: OnlineWebSignInRoute,
});

function OnlineWebSignInRoute() {
  const { returnTo, as, method } = Route.useSearch();
  const navigate = useNavigate();
  return (
    <OnlineWebSignIn
      key={as ?? "student"}
      returnTo={returnTo ?? "/online"}
      audience={as === "tutor" ? "tutor" : "student"}
      initialMethod={method === "email" ? "email" : "phone"}
      methodHref={(m) => onlineLoginMethodHref({ returnTo, as }, m)}
      onMethodChange={(m) =>
        void navigate({
          to: "/online/login",
          search: (prev) => ({ ...prev, method: m === "email" ? "email" : undefined }),
          replace: true,
        })
      }
    />
  );
}
