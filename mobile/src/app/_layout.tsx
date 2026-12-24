import "react-native-reanimated";
import { useEffect, useState } from "react";
import { Stack, type ErrorBoundaryProps } from "expo-router";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { QueryClient, QueryClientProvider, focusManager } from "@tanstack/react-query";
import { AppState, Platform } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { KeyboardProvider } from "react-native-keyboard-controller";
import { useFonts } from "expo-font";
import {
  NotoKufiArabic_400Regular,
  NotoKufiArabic_700Bold,
} from "@expo-google-fonts/noto-kufi-arabic";
import {
  Manrope_400Regular,
  Manrope_700Bold,
  Manrope_800ExtraBold,
} from "@expo-google-fonts/manrope";
import i18n from "i18next";
import { initI18n } from "@/lib/i18n";
import { startProfileLocaleSync } from "@shared/i18n/syncProfileLocale";
import { applyReadPolicy, readQueryDefaults } from "@shared/query/readPolicy";
import { supabase } from "@/lib/supabase";
import { installIncomingAuthUrlCapture } from "@/lib/auth/incomingAuthUrl";
import { shouldReloadForBootDirection } from "@/lib/bootDirection";
import { reloadApp } from "@/lib/reloadApp";
import {
  FONT_LOAD_TIMEOUT_MS,
  NATIVE_SPLASH_LAST_RESORT_MS,
  isBootstrapReady,
} from "@/lib/bootstrapReady";
import { captureMobileSentryException } from "@/lib/sentry";
import { AppErrorFallback } from "@/ui/AppErrorBoundary";
import { PushBridge } from "@/lib/push";
import { SessionProvider } from "@/lib/session";
import { AppReleaseGate } from "@/ui/AppReleaseGate";
import { LaunchGate, hideNativeSplashSafely } from "@/ui/LaunchGate";
import { ToastProvider } from "@/ui/Toast";
import { colors } from "@/ui/theme";

SplashScreen.preventAutoHideAsync();
// Catch famy://auth/callback links that arrive while the app is open.
installIncomingAuthUrlCapture();
// Last resort (issue 672): whatever happens during start-up, the native
// splash never stays on top of the app forever.
setTimeout(hideNativeSplashSafely, NATIVE_SPLASH_LAST_RESORT_MS);

/** A screen that throws shows a retry screen instead of closing the app (issue 673). */
export function ErrorBoundary(props: ErrorBoundaryProps) {
  return <AppErrorFallback {...props} scope="root" />;
}

const queryClient = applyReadPolicy(
  new QueryClient({ defaultOptions: { queries: { ...readQueryDefaults, staleTime: 30_000 } } }),
);

// React Query only knows about browser focus. On the phone, treat the app
// coming back to the foreground as "focused" so stale screens refetch.
if (Platform.OS !== "web") {
  focusManager.setEventListener((handleFocus) => {
    const sub = AppState.addEventListener("change", (state) => handleFocus(state === "active"));
    return () => sub.remove();
  });
}

export default function RootLayout() {
  const [i18nReady, setI18nReady] = useState(false);
  const [fontsTimedOut, setFontsTimedOut] = useState(false);
  const [fontsLoaded, fontError] = useFonts({
    NotoKufiArabic_400Regular,
    NotoKufiArabic_700Bold,
    Manrope_400Regular,
    Manrope_700Bold,
    Manrope_800ExtraBold,
  });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const { language, directionChanged } = await initI18n();
        // First launch on a phone in the other direction: reload once while
        // the splash is still up, so the first screen is laid out right (issue 671).
        // Native only: the web build lays out from CSS and never needs a reload.
        if (
          Platform.OS !== "web" &&
          (await shouldReloadForBootDirection(directionChanged, language, AsyncStorage))
        ) {
          await reloadApp("layout direction");
        }
      } catch (error) {
        captureMobileSentryException(error, { stage: "boot_i18n" });
      }
      if (!cancelled) setI18nReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Push and email are written server-side in profiles.locale, so the signed-in
  // profile follows the app language (set on sign-in and on every change).
  useEffect(() => {
    if (!i18nReady) return;
    return startProfileLocaleSync(supabase, i18n);
  }, [i18nReady]);

  // Fonts that fail or hang fall back to the system font (issue 672).
  useEffect(() => {
    const timer = setTimeout(() => setFontsTimedOut(true), FONT_LOAD_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);
  useEffect(() => {
    if (fontError) captureMobileSentryException(fontError, { stage: "boot_fonts" });
  }, [fontError]);

  const bootstrapReady = isBootstrapReady({ i18nReady, fontsLoaded, fontError, fontsTimedOut });
  if (!bootstrapReady) return null;

  return (
    <SafeAreaProvider>
      <KeyboardProvider>
        <QueryClientProvider client={queryClient}>
          <SessionProvider>
            <LaunchGate bootstrapReady={bootstrapReady}>
              {/* Maintenance / forced update run before the app's own routing. */}
              <AppReleaseGate>
                <ToastProvider>
                  <PushBridge />
                  <StatusBar style="dark" />
                  <Stack
                    screenOptions={{
                      headerShown: false,
                      contentStyle: { backgroundColor: colors.background },
                    }}
                  />
                </ToastProvider>
              </AppReleaseGate>
            </LaunchGate>
          </SessionProvider>
        </QueryClientProvider>
      </KeyboardProvider>
    </SafeAreaProvider>
  );
}
