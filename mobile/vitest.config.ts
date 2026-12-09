import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const mobileRoot = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(mobileRoot, "..");

export default defineConfig({
  root: mobileRoot,
  oxc: {
    tsconfig: path.join(mobileRoot, "tsconfig.vitest.json"),
  },
  resolve: {
    alias: {
      "@": path.join(mobileRoot, "src"),
      "@shared": path.join(repoRoot, "src/lib"),
    },
  },
  test: {
    name: "mobile-unit",
    environment: "node",
    include: [
      "src/lib/auth/__tests__/firebasePhone.test.ts",
      "src/lib/__tests__/cancelConfirm.test.ts",
      "src/lib/__tests__/bookingBack.test.ts",
      "src/lib/__tests__/bookingCairoTime.test.ts",
      "src/lib/auth/__tests__/firebasePhoneTestMode.test.ts",
      "src/lib/auth/__tests__/otpCodeInputLogic.test.ts",
      "src/lib/auth/__tests__/phoneOtpFlow.verify.test.ts",
      "src/ui/__tests__/keyboardFormLayout.test.ts",
      "src/ui/__tests__/launchGateTiming.test.ts",
      "src/ui/__tests__/parityFoundation.test.ts",
      "src/ui/__tests__/customerParity.test.ts",
      "src/ui/__tests__/customerPushDevices.test.ts",
      "src/ui/__tests__/workManagerRelease.test.ts",
      "src/lib/__tests__/familyMemberAge.test.ts",
      "src/lib/__tests__/memberInvalidReason.test.ts",
      "src/lib/__tests__/bookingDuration.test.ts",
      "src/lib/__tests__/ugcReportErrors.test.ts",
      "src/lib/__tests__/intlPluralRules.test.ts",
      "src/lib/__tests__/cacheInvalidation.test.ts",
      "src/lib/__tests__/sentryScrub.test.ts",
      "src/ui/__tests__/chatThreadPresentation.test.ts",
      "src/ui/__tests__/noGlobalCryptoRandomUUID.test.ts",
      "src/ui/__tests__/starRating.test.ts",
      "src/ui/__tests__/declineSheetNoLoop.test.tsx",
      "src/lib/__tests__/paymobWalletMethods.test.ts",
      "src/lib/__tests__/paymobPaymentChannel.test.ts",
      "src/lib/auth/__tests__/oauthMobile.test.ts",
      "src/ui/__tests__/homeFocusEvidence.test.ts",
      "src/ui/__tests__/themeTypeScale.test.ts",
      "src/ui/__tests__/avatarArtTokens.test.ts",
      "src/ui/__tests__/mobileUiConsistency.test.ts",
      "src/ui/__tests__/textFontScaleCap.test.ts",
      "src/lib/__tests__/homeFreezeDiagnostics.test.ts",
      "src/lib/__tests__/onlineSessionUi.test.ts",
      "src/lib/__tests__/customerCasesPure.test.ts",
      "src/lib/__tests__/bookingPolling.test.ts",
      "src/lib/__tests__/adminAccountRouting.test.ts",
      "src/lib/__tests__/redirectSystemPath.test.ts",
      "src/lib/__tests__/resolveOnlineLessonLink.test.ts",
      "src/lib/provider/__tests__/gates.test.ts",
      "src/lib/provider/__tests__/f5ProviderFixes.test.ts",
      "src/lib/provider/__tests__/onboardingErrors.test.ts",
      "src/lib/provider/__tests__/providerAccountBack.test.ts",
      "src/lib/provider/__tests__/providerHeaderBack.test.ts",
      "src/lib/provider/__tests__/pendingHomeTerminal.test.ts",
      "src/lib/provider/__tests__/proBookingConfirmedDock.test.ts",
      "src/ui/__tests__/providerGatingAccountMenu.test.ts",
      "src/lib/__tests__/r5Platform.test.ts",
    ],
    setupFiles: [path.join(repoRoot, "qa/vitest-unit-qa-env-guard.mjs")],
  },
});
