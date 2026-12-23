import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { BookingEntryLink } from "@/components/site/BookingEntryLink";
import { useBookingEntry } from "@/lib/auth/accountRole";

/** Mobile sticky booking CTA after first scroll (56px + safe area). Not for admin or provider accounts. */
export function SiteStickyBookBar() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const entryKind = useBookingEntry().kind;

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 48);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (entryKind === "workspace" || entryKind === "none") return null;

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-[100] border-t border-[var(--site-line)] bg-[var(--site-cream)] transition-transform duration-200 md:hidden ${
        show ? "translate-y-0" : "pointer-events-none translate-y-full"
      }`}
      data-testid="landing-sticky-book-bar"
      data-visible={show ? "true" : "false"}
      aria-hidden={!show}
      inert={!show}
    >
      <div className="flex h-14 items-center px-4 pb-[env(safe-area-inset-bottom)]">
        <BookingEntryLink workspace="hide" className="site-btn-primary h-11 w-full text-sm">
          {t("site.hero.startBooking")}
        </BookingEntryLink>
      </div>
    </div>
  );
}
