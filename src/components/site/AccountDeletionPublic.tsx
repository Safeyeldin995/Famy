import { Link } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { SiteLayout, SiteSection } from "@/components/site/SiteLayout";
import { ACCOUNT_DELETE_INTENT, ACCOUNT_DELETE_PATH } from "@/lib/web/webSurface";
import { siteCard } from "@/components/site/siteStyles";

/** Signed-out view for `/account/delete` (Google Play web deletion URL). */
export function AccountDeletionPublic() {
  const { t } = useTranslation();
  const deletedItemsRaw = t("accountDeletion.deletedItems", { returnObjects: true });
  const deletedItems = Array.isArray(deletedItemsRaw) ? (deletedItemsRaw as string[]) : [];

  return (
    <SiteLayout>
      <SiteSection className="py-14 md:py-20">
        <h1 className="text-[2rem] font-extrabold md:text-[2.75rem]">
          {t("accountDeletion.title")}
        </h1>
        <p className="mt-5 max-w-3xl text-pro-16 leading-relaxed text-muted-foreground">
          {t("accountDeletion.intro")}
        </p>
        <p className="mt-3 max-w-3xl text-pro-16 leading-relaxed text-muted-foreground">
          {t("accountDeletion.webPublicLead")}
        </p>

        <section className={`mt-8 max-w-3xl p-6 ${siteCard}`}>
          <h2 className="text-pro-18 font-extrabold">{t("accountDeletion.deletedTitle")}</h2>
          <ul className="mt-3 list-disc space-y-1 ps-5 text-pro-14 leading-relaxed text-muted-foreground">
            {deletedItems.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>

        <section className={`mt-5 max-w-3xl p-6 ${siteCard}`}>
          <h2 className="text-pro-18 font-extrabold">{t("accountDeletion.keptTitle")}</h2>
          <p className="mt-3 text-pro-14 leading-relaxed text-muted-foreground">
            {t("accountDeletion.keptBody")}
          </p>
        </section>

        <div className="mt-8 flex flex-col items-start gap-4">
          {/* Phone, email and Google accounts all sign in here (#718). */}
          <Link
            to="/online/login"
            search={{ returnTo: ACCOUNT_DELETE_PATH }}
            className="focus-ring inline-flex min-h-12 items-center justify-center rounded-full bg-brand px-8 text-pro-16 font-extrabold text-brand-foreground"
          >
            {t("accountDeletion.webSignIn")}
          </Link>
          <Link
            to="/login"
            search={{ intent: ACCOUNT_DELETE_INTENT }}
            className="focus-ring text-pro-14 font-bold text-brand-text underline-offset-4 hover:underline"
          >
            {t("accountDeletion.webSignInPhonePassword")}
          </Link>
        </div>
      </SiteSection>
    </SiteLayout>
  );
}
