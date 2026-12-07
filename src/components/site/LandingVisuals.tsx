import type { ReactNode } from "react";
import { MockHeroBookingScreen } from "@/components/site/LandingUiMocks";

const SHAPE = "pointer-events-none absolute rounded-full";

export function LandingHeroPhoneMock({ accentColors }: { accentColors: string[] }) {
  const [a = "#FFD9A8", b = "#BFE8D2", c = "#E4D4FF"] = accentColors;
  return (
    <div className="relative mx-auto w-full max-w-[20rem] md:max-w-[22rem]" data-testid="landing-hero-visual">
      <div className={`${SHAPE} -start-6 top-4 h-40 w-40 md:-start-10 md:h-52 md:w-52`} style={{ background: a }} />
      <div
        className={`${SHAPE} -end-4 bottom-8 h-28 w-28 md:-end-8 md:h-36 md:w-36`}
        style={{ background: b, borderRadius: "999px 999px 0 999px" }}
      />
      <div
        className="pointer-events-none absolute -bottom-4 start-1/3 h-24 w-24 rounded-ss-[100%] md:h-32 md:w-32"
        style={{ background: c }}
        aria-hidden="true"
      />
      <div className="site-mock-shadow relative w-[20rem] max-w-full">
        <MockHeroBookingScreen />
      </div>
    </div>
  );
}

export function LandingAppPhoneMock({ children }: { children?: ReactNode }) {
  return (
    <div
      className="site-mock-shadow mx-auto w-[18rem] max-w-full -rotate-6 md:w-[20rem]"
      data-testid="landing-app-phone"
    >
      {children ?? <MockHeroBookingScreen />}
    </div>
  );
}