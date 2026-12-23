import { readFailed } from "@/lib/query/readPolicy";
import { QueryError } from "@/components/famio/QueryError";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { useApp } from "@/lib/store";
import { resolveLandingForCurrentUser, resolveSplashNavigationTarget } from "@/lib/auth/landing";
import { useMyProfile } from "@/lib/db/queries";
import { FamySplashScreen } from "@/components/famio/FamySplashScreen";
import { markFamySplashPlayed, shouldPlayFamySplash } from "@/lib/splash/famySplashState";

export const Route = createFileRoute("/app")({
  component: Splash,
});

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
    setReduced(mq.matches);
    const onChange = () => setReduced(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  return reduced;
}

function Splash() {
  const navigate = useNavigate();
  const { onboarded } = useApp();
  const profileQ = useMyProfile();
  const reducedMotion = usePrefersReducedMotion();
  const playAnimation = shouldPlayFamySplash();

  const [animationComplete, setAnimationComplete] = useState(!playAnimation);
  const onSplashComplete = useCallback(() => setAnimationComplete(true), []);
  // A failed read is not an unfinished profile: it must not send the person to /setup.
  const profileFailed = readFailed(profileQ);
  const appReady = !profileQ.isLoading && !profileFailed;

  const goNext = useCallback(async () => {
    markFamySplashPlayed();
    if (!onboarded) {
      navigate({ to: "/onboarding", replace: true });
      return;
    }
    const landing = await resolveLandingForCurrentUser();
    const target = resolveSplashNavigationTarget({
      onboarded,
      landing,
      profileFullName: profileQ.data?.full_name,
      profilePhone: profileQ.data?.phone,
      profilePhoneVerified: profileQ.data?.phone_verified,
    });
    navigate({ to: target, replace: true });
  }, [
    navigate,
    onboarded,
    profileQ.data?.full_name,
    profileQ.data?.phone,
    profileQ.data?.phone_verified,
  ]);

  useEffect(() => {
    if (!animationComplete || !appReady) return;
    void goNext();
  }, [animationComplete, appReady, goNext]);

  if (playAnimation && !(animationComplete && profileFailed)) {
    return (
      <FamySplashScreen reducedMotion={reducedMotion} onAnimationComplete={onSplashComplete} />
    );
  }

  return profileFailed ? <QueryError onRetry={() => void profileQ.refetch()} /> : null;
}
