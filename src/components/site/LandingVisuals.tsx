import type { ReactNode } from "react";
import { MockHeroBookingScreen } from "@/components/site/LandingUiMocks";

const SHAPE = "pointer-events-none absolute rounded-full";

export function LandingHeroPhoneMock({ accentColors }: { accentColors: string[] }) {
  const [a = "#FFD9A8", b = "#BFE8D2", c = "#E4D4FF"] = accentColors;
  return (
    <div
      className="relative mx-auto w-full max-w-[20rem] md:max-w-[22rem]"
      data-testid="landing-hero-visual"
    >
      <div
        className={`${SHAPE} -start-10 top-0 h-48 w-48 md:-start-14 md:h-[15rem] md:w-[15rem]`}
        style={{ background: a }}
      />
      <div
        className={`${SHAPE} -end-8 bottom-4 h-36 w-36 md:-end-12 md:bottom-0 md:h-44 md:w-44`}
        style={{ background: b, borderRadius: "999px 999px 0 999px" }}
      />
      <div
        className="pointer-events-none absolute -bottom-6 start-1/4 h-32 w-32 rounded-ss-[100%] md:h-40 md:w-40"
        style={{ background: c }}
        aria-hidden="true"
      />
      <div className="site-mock-shadow relative w-[20rem] max-w-full bg-white">
        <MockHeroBookingScreen />
      </div>
    </div>
  );
}

export function LandingAppPhoneMock({ children }: { children?: ReactNode }) {
  return (
    <div
      className="site-mock-shadow mx-auto w-[18rem] max-w-full -rotate-6 bg-white md:w-[20rem]"
      data-testid="landing-app-phone"
    >
      {children ?? <MockHeroBookingScreen />}
    </div>
  );
}