import { readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import { formatEgyptPhoneLocal } from "@/lib/otp/normalizePhone";
import { CustomerProfilePhoto } from "@/components/famio/CustomerProfilePhoto";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useTranslation } from "react-i18next";
import { AppShell, SecondaryButton } from "@/components/famio/ui";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { LanguageToggle } from "@/components/famio/LanguageToggle";
import { useApp } from "@/lib/store";
import { useMyProfile, useDefaultAddress } from "@/lib/db/queries";
import { setLanguage, currentLang } from "@/lib/i18n";
import { supabase } from "@/integrations/supabase/client";
import { AuthGate } from "@/components/famio/AuthGate";
import { useQueryClient } from "@tanstack/react-query";
import {
  MapPin,
  Users,
  Bell,
  Globe,
  HelpCircle,
  FileText,
  Shield,
  LogOut,
  ChevronRight,
  Heart,
  Tag,
  GraduationCap,
  House,
} from "lucide-react";
import { ICON_STROKE } from "@/lib/icons/constants";
import { v5Card } from "@/lib/web/v5Classes";

export const Route = createFileRoute("/profile")({ component: ProfileRoute });

function ProfileRoute() {
  return (
    <AuthGate>
      <Profile />
    </AuthGate>
  );
}

function Profile() {
  const { reset } = useApp();
  const profileQ = useMyProfile();
  const addressQ = useDefaultAddress();
  const nav = useNavigate();
  const qc = useQueryClient();
  const { t } = useTranslation();
  const lang = currentLang();

  const handleLogout = async () => {
    await qc.cancelQueries();
    qc.clear();
    await supabase.auth.signOut();
    reset();
    nav({ to: "/", replace: true });
  };

  return (
    <AppShell>
      <CustomerPageHeader
        title={t("profile.title")}
        subtitle={t("profile.subtitle")}
        right={<LanguageToggle variant="pill" />}
      />
      <div className="px-5">
        {readFailed(profileQ) ? (
          <div className="mt-4">
            <QueryError compact onRetry={() => void profileQ.refetch()} />
          </div>
        ) : null}
        <div className={`mt-4 p-4 ${v5Card}`}>
          <div className="flex items-center gap-5">
            <CustomerProfilePhoto
              src={profileQ.data?.avatar_url}
              avatarStyle={profileQ.data?.avatar_style}
              name={profileQ.data?.full_name || t("profile.famioUser")}
            />
            <div className="min-w-0 flex-1">
              <div className="break-words text-pro-18 font-extrabold text-foreground">
                {profileQ.data?.full_name || t("profile.famioUser")}
              </div>
              <div
                className="mt-0.5 truncate text-pro-14 font-bold text-muted-foreground"
                dir="ltr"
              >
                {profileQ.data?.phone ? formatEgyptPhoneLocal(profileQ.data.phone) : "—"}
              </div>
              <Link
                to={"/setup"}
                className="focus-ring inline-flex min-h-11 items-center text-pro-13 font-bold text-brand-text"
              >
                {t("customerHome.profileEdit")}
              </Link>
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 px-5 pt-4 lg:max-w-xl" data-testid="profile-account-actions">
        <Link
          to="/"
          className="focus-ring flex h-12 items-center justify-center gap-2 rounded-full border border-[var(--site-line)] bg-white text-pro-14 font-extrabold text-foreground"
        >
          <House className="h-4 w-4" aria-hidden="true" />
          {t("profile.backToSite")}
        </Link>
        <SecondaryButton className="w-full !h-12 !rounded-full !text-destructive" onClick={handleLogout}>
          <LogOut className="h-4 w-4" aria-hidden="true" />
          {t("profile.logout")}
        </SecondaryButton>
      </div>
      <div className="px-5 pb-6 pt-4">
        <div className="lg:grid lg:grid-cols-2 lg:items-start lg:gap-x-6">
          <Section title={t("profile.myFamio")}>
            <Row
              to={"/favorites"}
              icon={<Heart className="h-5 w-5" />}
              label={t("profile.favorites")}
            />
            <Row
              to={"/promo-codes"}
              icon={<Tag className="h-5 w-5" />}
              label={t("profile.promoCodes")}
              sub={t("profile.promoCodesSub")}
            />
            <Row
              to={"/addresses"}
              icon={<MapPin className="h-5 w-5" />}
              label={t("profile.addresses")}
              sub={
                addressQ.data?.area
                  ? customerAreaLabel(addressQ.data.area, t)
                  : t("profile.addAddress")
              }
            />
            <Row
              to={"/family-members"}
              icon={<Users className="h-5 w-5" />}
              label={t("profile.family")}
              sub={t("profile.familySub")}
            />
            <Row
              to={"/account/students"}
              icon={<GraduationCap className="h-5 w-5" />}
              label={t("studentMatch.page.title")}
              sub={t("profile.studentsSub")}
            />
          </Section>

          <Section title={t("profile.preferences")}>
            <Row
              to={"/notification-preferences"}
              icon={<Bell className="h-5 w-5" />}
              label={t("common.notifications")}
              sub={t("notifPrefs.title")}
            />
            <button
              type="button"
              onClick={() => setLanguage(lang === "ar" ? "en" : "ar")}
              className="w-full text-start"
            >
              <div className="flex items-center gap-4 px-5 py-4 active:bg-surface-2">
                <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand/8 text-brand-text">
                  <Globe className="h-5 w-5" aria-hidden="true" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="min-w-0 break-words text-pro-16 font-extrabold text-foreground">
                    {t("profile.language")}
                  </div>
                  <div className="mt-0.5 truncate text-pro-12 font-bold text-muted-foreground">
                    {lang === "ar" ? t("common.arabic") : t("common.english")}
                  </div>
                </div>
                <ChevronRight
                  className="h-4 w-4 text-muted-foreground rtl-flip"
                  strokeWidth={ICON_STROKE}
                  aria-hidden="true"
                />
              </div>
            </button>
          </Section>

          <Section title={t("profile.support")}>
            <Row
              to={"/help"}
              icon={<HelpCircle className="h-5 w-5" />}
              label={t("profile.help")}
            />
            <Row
              to="/terms"
              icon={<FileText className="h-5 w-5" />}
              label={t("profile.terms")}
            />
            <Row
              to="/privacy"
              icon={<Shield className="h-5 w-5" />}
              label={t("profile.privacy")}
            />
            
          </Section>
        </div>

        <div className="mt-6 space-y-2 lg:mx-auto lg:max-w-sm">
          <Link
            to={"/account/delete"}
            className="focus-ring flex min-h-11 w-full items-center justify-center py-3 text-pro-12 font-semibold text-destructive"
          >
            {t("accountDeletion.menuLabel")}
          </Link>
        </div>
      </div>
    </AppShell>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mt-8">
      <h2 className="mb-3 px-1 text-pro-12 font-black uppercase tracking-widest text-muted-foreground">
        {title}
      </h2>
      <div className={`overflow-hidden divide-y divide-[var(--site-line)] ${v5Card}`}>
        {children}
      </div>
    </div>
  );
}

function Row({
  icon,
  label,
  sub,
  to,
}: {
  icon: React.ReactNode;
  label: string;
  sub?: string;
  to?: string;
}) {
  const inner = (
    <div className="focus-ring tap-scale flex items-center gap-4 px-5 py-4 transition-colors hover:bg-surface-2">
      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-brand/8 text-brand-text">
        {icon}
      </div>
      <div className="min-w-0 flex-1">
        <div className="min-w-0 break-words text-pro-16 font-extrabold text-foreground">{label}</div>
        {sub ? (
          <div className="mt-0.5 text-pro-12 font-bold text-muted-foreground">{sub}</div>
        ) : null}
      </div>
      {to && (
        <ChevronRight
          className="h-5 w-5 text-muted-foreground rtl-flip"
          strokeWidth={ICON_STROKE}
        />
      )}
    </div>
  );
  if (to)
    return (
      <Link to={to as any} className="block w-full">
        {inner}
      </Link>
    );
  return <div className="w-full text-start">{inner}</div>;
}
