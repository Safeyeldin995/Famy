import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { CUSTOMER_BOOKING_PATH } from "@/components/site/landingServiceColors";

/** Mobile sticky «ابدأ الحجز» after first scroll. */
export function SiteStickyBookBar() {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);

  useEffect(() => {
    const onScroll = () => setShow(window.scrollY > 120);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  if (!show) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-50 border-t border-[#EADFE4] bg-[#FFF6EE] p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] md:hidden">
      <Link to={CUSTOMER_BOOKING_PATH} className="site-btn-primary w-full">
        {t("site.hero.startBooking")}
      </Link>
    </div>
  );
}