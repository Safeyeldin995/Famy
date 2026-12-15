import { Link } from "@tanstack/react-router";
import { ShieldCheck } from "lucide-react";
import type { Provider } from "@/lib/mock/data";
import { useTranslation } from "react-i18next";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { ProviderRatingMeta } from "./ProviderListRow";
import { useCustomerPreviewMode } from "./useCustomerPreviewPath";
import { formatEGP } from "@/lib/format";
import { customerRoleLabel } from "./customerProviders";
import { ElderCareTypeBadge } from "@/components/booking/ElderCareTypeBadge";
import type { ElderCareProviderType } from "@/lib/booking/elderCareDetails";

export function ProviderCard({
  p,
  subtitle,
  categoryLabel,
  linkTo,
  grouped = false,
  careType = null,
}: {
  p: Provider & { categorySlugs?: string[] };
  subtitle?: string;
  categoryLabel?: string;
  /** Override destination (e.g. online web tutor profile). */
  linkTo?: { to: string; params: Record<string, string> };
  /** Row inside a single v5 list card (no outer border). */
  grouped?: boolean;
  /** Elder care only: nurse or companion. */
  careType?: ElderCareProviderType | null;
}) {
  const preview = useCustomerPreviewMode();
  const { t } = useTranslation();
  const destination = linkTo ?? {
    to: preview ? "/preview/provider/$id" : "/provider/$id",
    params: { id: p.id },
  };
  return (
    <Link
      to={destination.to}
      params={destination.params}
      className={`focus-ring block min-h-11 p-4 ${grouped ? "bg-white" : "rounded-[1.375rem] border border-[var(--site-line)] bg-white shadow-[var(--site-card-shadow)]"}`}
    >
      <div className="flex items-start gap-3">
        <ProfileAvatar
          src={p.avatar}
          avatarStyle={p.avatarStyle}
          name={p.name}
          className="h-14 w-14 rounded-full text-pro-18"
        />
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <h3 className="break-words text-pro-16 font-bold">
              {p.name || t("provider2.unnamed")}
            </h3>
            {p.badges.includes("ID Verified") && (
              <ShieldCheck
                className="h-4 w-4 shrink-0 text-success"
                aria-label={t("common.verified")}
              />
            )}
          </div>
          <p className="mt-1 text-pro-13 text-muted-foreground">
            {categoryLabel || customerRoleLabel(p.categorySlugs ?? [p.category], t)}
          </p>
          {careType ? <ElderCareTypeBadge careType={careType} gender={p.gender} className="mt-1" /> : null}
          <div className="mt-2 flex flex-wrap items-center gap-1 text-pro-12 text-muted-foreground">
            <ProviderRatingMeta rating={p.rating} reviews={p.reviews} />
          </div>
          <p className="mt-2 text-pro-14 font-bold">
            {subtitle || formatEGP(p.hourlyRate, { perHour: true })}
          </p>
        </div>
      </div>
    </Link>
  );
}

export function ProviderTile({ p }: { p: Provider }) {
  return (
    <div className="w-64 shrink-0">
      <ProviderCard p={p} />
    </div>
  );
}
