import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Star } from "lucide-react";
import { ProfileAvatar } from "@/components/provider/ProfileAvatar";
import { useTranslation } from "react-i18next";
import { StatusPill } from "@/components/famio/ui";
import { ICON_STROKE_BOLD } from "@/lib/icons/constants";
import { formatNumber } from "@/lib/format";
import { useCustomerPreviewMode } from "./useCustomerPreviewPath";

export function ProviderListRow({
  to,
  params,
  avatar,
  avatarStyle,
  name,
  subtitle,
  meta,
  pill,
  trailing,
  grouped = false,
  className = "",
}: {
  to: string;
  params?: Record<string, string>;
  avatar: string | null | undefined;
  /** `profiles.avatar_style` of the provider. */
  avatarStyle?: string | null;
  name: string;
  subtitle?: string;
  meta?: ReactNode;
  pill?: { label: string; tone?: "brand" | "ink" | "success" | "muted" | "warning" };
  trailing?: ReactNode;
  /** Row inside one v5 list card (no outer border/shadow). */
  grouped?: boolean;
  className?: string;
}) {
  const preview = useCustomerPreviewMode();
  const resolvedTo = preview && to === "/provider/$id" ? "/preview/provider/$id" : to;

  return (
    <Link
      to={resolvedTo as any}
      params={params as any}
      className={`focus-ring tap-scale flex items-center gap-4 p-4 ${
        grouped
          ? "bg-white hover:bg-[var(--site-soft)]"
          : "rounded-[1.375rem] border border-[var(--site-line)] bg-white shadow-[var(--site-card-shadow)] transition-shadow hover:shadow-md"
      } ${className}`}
    >
      <ProfileAvatar
        src={avatar}
        avatarStyle={avatarStyle}
        name={name}
        className="h-14 w-14 rounded-full text-pro-18"
      />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <p className="truncate text-pro-16 font-extrabold text-foreground">{name}</p>
          {pill ? <StatusPill tone={pill.tone ?? "brand"}>{pill.label}</StatusPill> : null}
        </div>
        {subtitle ? (
          <p className="mt-0.5 truncate text-pro-13 font-bold text-brand">{subtitle}</p>
        ) : null}
        {meta ? (
          <div className="mt-1.5 flex items-center gap-1 text-pro-13 font-bold text-muted-foreground">
            {meta}
          </div>
        ) : null}
      </div>
      {trailing}
    </Link>
  );
}

export function ProviderRatingMeta({ rating, reviews }: { rating: number; reviews?: number }) {
  const { t } = useTranslation();
  if (reviews === 0 || (reviews == null && rating <= 0))
    return <span>{t("providerPage.newOnFamy")}</span>;
  return (
    <>
      <Star
        className="h-3.5 w-3.5 fill-warning text-warning"
        strokeWidth={ICON_STROKE_BOLD}
        aria-hidden="true"
      />
      <span>{formatNumber(rating)}</span>
      {reviews != null ? (
        <span className="font-normal text-muted-foreground">({formatNumber(reviews)})</span>
      ) : null}
    </>
  );
}
