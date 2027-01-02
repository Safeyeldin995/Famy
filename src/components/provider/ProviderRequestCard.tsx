import {
  providerEarningLabelKey,
  providerEarningKind,
  type ProviderEarningBooking,
} from "@/lib/support/generalTicket";
import { Link } from "@tanstack/react-router";
import { bookingMemberAgeTranslation } from "@/lib/familyMemberAge";
import { useTranslation } from "react-i18next";
import type { BookingParty } from "@/lib/db/booking-parties";
import { useBookingExpirySettings } from "@/lib/db/settings-queries";
import { formatDate, formatTime, formatEGP } from "@/lib/format";
import { proPath } from "@/lib/provider/proPath";
import { BookingRequestActions } from "./BookingRequestActions";
import { BookingCountdown } from "./BookingCountdown";
import { ProfileAvatar } from "./ProfileAvatar";
import { supervisionModeProviderLabel, hasSupervisionNote } from "@/lib/booking/supervisionMode";
import { providerBookingValue } from "@/lib/earnings/aggregateProviderEarnings";
import { BabysittingDetailsCard } from "@/components/booking/BabysittingDetailsCard";
import { isBabysittingCategorySlug } from "@/lib/booking/babysittingRecipient";

type RequestBooking = {
  id: string;
  start_at: string;
  created_at?: string;
  price_subtotal?: number | null;
  price_extras_total?: number | null;
  price_travel_fee?: number | null;
  /** Server-stored net, snapshotted when the request was created (never computed here). */
  price_provider_net?: number | null;
  supervision_mode?: string | null;
  customer?: {
    full_name?: string | null;
    avatar_url?: string | null;
    avatar_style?: string | null;
  } | null;
  service?: {
    name_ar?: string | null;
    name_en?: string | null;
    category?: { slug?: string | null } | null;
  } | null;
  party?: BookingParty;
  babysitting_details?: unknown;
  child_count?: number | null;
  children?: Parameters<typeof BabysittingDetailsCard>[0]["children"];
};

/** Uses only the area and age already returned by the party-checked query. */
export function ProviderRequestCard({ booking: b }: { booking: RequestBooking }) {
  const { t, i18n } = useTranslation();
  const lang = i18n.language;
  const ar = lang.startsWith("ar");
  const expiry = useBookingExpirySettings();
  const name = b.customer?.full_name || t("pro.common.customer");
  const area = (ar ? b.party?.zone_name_ar : b.party?.zone_name_en) || b.party?.area;
  const child = b.party?.member_first_name;
  const age = bookingMemberAgeTranslation(b.party);
  return (
    <article className="overflow-hidden rounded-2xl border border-border/50 bg-surface">
      <Link
        to={proPath("/pro/booking/$id") as "/pro/booking/$id"}
        params={{ id: b.id }}
        className="focus-ring block space-y-2 p-3"
      >
        <div className="flex items-center gap-3">
          <ProfileAvatar
            src={b.customer?.avatar_url}
            avatarStyle={b.customer?.avatar_style}
            name={name}
            className="h-12 w-12 shrink-0 rounded-xl"
          />
          <h3 className="min-w-0 flex-1 break-words text-pro-16 font-extrabold">{name}</h3>
          <div className="shrink-0 text-end">
            <p className="whitespace-nowrap text-pro-16 font-extrabold text-brand-text">
              {formatEGP(providerBookingValue(b), undefined, lang)}
            </p>
            <p className="text-pro-12 text-muted-foreground">{t("pro.earnings.bookingValue")}</p>
          </div>
        </div>
        <p className="text-pro-14 font-bold">{ar ? b.service?.name_ar : b.service?.name_en}</p>
        {b.price_provider_net != null && Number.isFinite(Number(b.price_provider_net)) ? (
          <p className="flex items-center justify-between gap-2 text-pro-13">
            <span className="text-muted-foreground">
              {t(
                providerEarningLabelKey(
                  "pending",
                  providerEarningKind(b as ProviderEarningBooking),
                ),
              )}
            </span>
            <span className="whitespace-nowrap font-extrabold">
              {formatEGP(Number(b.price_provider_net), undefined, lang)}
            </span>
          </p>
        ) : null}
        {(area || child) && (
          <p className="text-pro-13 text-muted-foreground">
            {[area, child ? `${child} · ${t(age.key, { count: age.count })}` : null]
              .filter(Boolean)
              .join(" · ")}
          </p>
        )}
        {!isBabysittingCategorySlug(b.service?.category?.slug) &&
        hasSupervisionNote(b.supervision_mode) ? (
          <p className="text-pro-13 text-muted-foreground">
            {supervisionModeProviderLabel(b.supervision_mode, t)}
          </p>
        ) : null}
        {isBabysittingCategorySlug(b.service?.category?.slug) ? (
          <BabysittingDetailsCard
            details={b.babysitting_details}
            childCount={b.child_count}
            children={b.children}
            status="pending"
            supervisionMode={b.supervision_mode}
          />
        ) : null}
        <p className="text-pro-13 text-muted-foreground">
          {formatDate(new Date(b.start_at), undefined, lang)} ·{" "}
          {formatTime(new Date(b.start_at), lang)}
        </p>
        {b.created_at && (
          <BookingCountdown createdAt={b.created_at} startAt={b.start_at} settings={expiry.data} />
        )}
      </Link>
      <BookingRequestActions id={b.id} />
    </article>
  );
}
