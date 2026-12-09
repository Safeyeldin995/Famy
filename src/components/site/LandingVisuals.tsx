import type { ReactNode } from "react";
import {
  LandingV2HomePhone,
  LandingV2ProviderListFragment,
} from "@/components/site/LandingV2Fragments";

export function LandingHeroPhoneMock(_props: { accentColors: string[] }) {
  return (
    <div
      className="relative mx-auto w-full max-w-[20rem] md:max-w-[22rem]"
      data-testid="landing-hero-visual"
    >
      <LandingV2HomePhone />
    </div>
  );
}

export function LandingAppPhoneMock({ children }: { children?: ReactNode }) {
  return (
    <div className="mx-auto max-w-full -rotate-3 md:-rotate-6" data-testid="landing-app-phone">
      {children ?? <LandingV2ProviderListFragment />}
    </div>
  );
}
