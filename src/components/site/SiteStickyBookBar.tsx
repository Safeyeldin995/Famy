import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CUSTOMER_BOOKING_PATH } from "@/components/site/landingServiceColors";

/** Mobile sticky «ابدأ الحجز» after first scroll (56px + safe area). */
export function SiteStickyBookBar() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 48);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      className={`fixed inset-x-0 bottom-0 z-[100] border-t border-[var(--site-line)] bg-[var(--site-cream)] transition-transform duration-200 md:hidden ${
        show ? "translate-y-0" : "pointer-events-none translate-y-full"
      }`}
      data-testid="landing-sticky-book-bar"
      data-visible={show ? "true" : "false"}
      aria-hidden={!show}
    >
      <div className="flex h-14 items-center px-4 pb-[env(safe-area-inset-bottom)]">
        <Link to={CUSTOMER_BOOKING_PATH} className="site-btn-primary h-11 w-full text-sm">
          {t("site.hero.startBooking")}
        </Link>
      </div>
    </div>
  );
}