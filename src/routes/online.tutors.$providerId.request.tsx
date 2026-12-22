import { createFileRoute, Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { OnlineLessonRequestForm } from "@/components/online/OnlineLessonRequestForm";
import { requireOnlineWebSession } from "@/lib/web/onlineWebSession";
import { useMyProvider } from "@/lib/db/provider-queries";
import { OnlineWebTutorAccountNotice } from "@/components/online/OnlineWebTutorAccountNotice";
import { CustomerOnlyBookingNotice } from "@/components/famio/CustomerOnlyBookingNotice";
import { useMarketplaceViewer } from "@/lib/auth/marketplaceViewer";
import { siteHeadPrivate, siteLanguage } from "@/lib/site/seo";

type RequestSearch = { learner?: string; cap?: string };

export const Route = createFileRoute("/online/tutors/$providerId/request")({
  validateSearch: (search: Record<string, unknown>): RequestSearch => ({
    learner: typeof search.learner === "string" && search.learner ? search.learner : undefined,
    cap: typeof search.cap === "string" && search.cap ? search.cap : undefined,
  }),
  beforeLoad: async ({ location }) => {
    await requireOnlineWebSession(location.href);
  },
  // The session redirect is client-only and robots.txt has no wildcard for this path,
  // so the server-rendered noindex is what keeps the shell out of search results.
  head: ({ matches, params }) =>
    siteHeadPrivate(
      `/online/tutors/${params.providerId}/request`,
      {
        ar: { title: "طلب حصة أونلاين | فامي", description: "اطلب حصة أونلاين على فامي" },
        en: {
          title: "Request an online lesson | Famy",
          description: "Request an online lesson on Famy",
        },
      },
      siteLanguage(matches),
    ),
  component: OnlineTutorRequestRoute,
});

function OnlineTutorRequestRoute() {
  const { providerId } = Route.useParams();
  const search = Route.useSearch();
  const { t } = useTranslation();
  const myProviderQ = useMyProvider();
  const isTutorAccount = Boolean(myProviderQ.data?.id);
  // Only customers can request a lesson; an admin account gets a notice, not a failing form.
  const { viewer } = useMarketplaceViewer();
  return (
    <div className="space-y-4 rounded-3xl bg-white p-6 shadow-sm">
      <Link
        to="/online/tutors/$providerId"
        params={{ providerId }}
        className="text-pro-14 font-bold text-brand-text"
      >
        {t("common.back")}
      </Link>
      <h1 className="text-pro-22 font-extrabold">{t("onlineWeb.request.title")}</h1>
      {myProviderQ.isLoading || viewer === "loading" ? (
        <p className="text-pro-14 text-muted-foreground">{t("common.loading")}</p>
      ) : isTutorAccount ? (
        <OnlineWebTutorAccountNotice />
      ) : viewer === "notCustomer" ? (
        <CustomerOnlyBookingNotice />
      ) : (
        <OnlineLessonRequestForm
          providerId={providerId}
          initialLearnerId={search.learner}
          initialCapabilityId={search.cap}
        />
      )}
    </div>
  );
}
