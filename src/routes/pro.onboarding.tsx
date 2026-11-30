import { onboardingSection } from "@/lib/provider/onboardingSection";
import { createFileRoute } from "@tanstack/react-router";
import { OnboardingRoute } from "@/pages/pro.onboarding";

export const Route = createFileRoute("/pro/onboarding")({
  validateSearch: onboardingSection,
  component: OnboardingRoute,
});
