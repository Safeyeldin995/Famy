import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useBookingEntry } from "@/lib/auth/accountRole";
import { CUSTOMER_BOOKING_PATH } from "@/components/site/landingServiceDestinations";

/**
 * A booking call to action that is shown only to people who can book (guests,
 * who sign in on the way, and customers). One account, one role: an admin or a
 * provider never sees it.
 *
 *  - `workspace="show"` (the page's main button): an admin or provider sees one
 *    link to their own area instead («لوحة الإدارة», «لوحتي»);
 *  - `workspace="hide"` (secondary buttons, the header): they see nothing, the
 *    header's account link already leads to their area.
 *
 * The server and the first browser render show the booking link (the session is
 * in browser storage). Once the session is read and the account is signed in,
 * the button keeps its place but is invisible until the roles are known, so a
 * known admin never sees «احجز» and the layout does not jump.
 */
export function BookingEntryLink({
  to = CUSTOMER_BOOKING_PATH,
  workspace,
  className,
  onClick,
  children,
}: {
  to?: string;
  workspace: "show" | "hide";
  className?: string;
  onClick?: () => void;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const entry = useBookingEntry();
  if (entry.kind === "book") {
    return (
      <Link to={to} className={className} onClick={onClick} data-booking-cta="">
        {children}
      </Link>
    );
  }
  if (entry.kind === "pending") {
    return (
      <span className={`${className ?? ""} invisible`} aria-hidden="true">
        {children}
      </span>
    );
  }
  if (entry.kind === "workspace" && workspace === "show") {
    return (
      <Link
        to={entry.workspace.to}
        className={className}
        onClick={onClick}
        data-testid="account-workspace-entry"
      >
        {t(entry.workspace.labelKey)}
      </Link>
    );
  }
  return null;
}
