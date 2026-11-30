import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import { router, type ErrorBoundaryProps } from "expo-router";
import i18n from "i18next";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";
import { captureMobileSentryException } from "@/lib/sentry";
import { appErrorCopy } from "@/lib/appErrorCopy";
import { Button } from "./Button";
import { Text } from "./Text";
import { colors, space } from "./theme";

/**
 * Shown by Expo Router when a screen throws while rendering (issue 673).
 * One broken screen no longer closes the whole app: the person can try again
 * or go back home. Reads the copy straight from the locale files, so it works
 * even if the error happened before i18n finished starting.
 */
export function AppErrorFallback({
  error,
  retry,
  scope,
}: ErrorBoundaryProps & { scope: "root" | "customer" | "provider" }) {
  const copy = appErrorCopy(i18n.language, { ar: ar.appError, en: en.appError });
  useEffect(() => {
    captureMobileSentryException(error, { stage: "error_boundary", scope });
  }, [error, scope]);
  const goHome = () => {
    try {
      router.replace("/");
    } catch {
      void retry();
    }
  };
  return (
    <View testID="app-error-boundary" style={styles.root}>
      <View style={styles.body}>
        <Text size="title" weight="heavy" style={styles.center}>
          {copy.title}
        </Text>
        <Text tone="muted" style={styles.center}>
          {copy.body}
        </Text>
      </View>
      <View style={styles.actions}>
        <Button label={copy.retry} onPress={() => void retry()} />
        <Button variant="secondary" label={copy.home} onPress={goHome} />
      </View>
    </View>
  );
}

/** Route-level boundaries: export as `ErrorBoundary` from a layout or screen. */
export function CustomerErrorBoundary(props: ErrorBoundaryProps) {
  return <AppErrorFallback {...props} scope="customer" />;
}

export function ProviderErrorBoundary(props: ErrorBoundaryProps) {
  return <AppErrorFallback {...props} scope="provider" />;
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    justifyContent: "center",
    gap: space.xl,
    padding: space.xl,
    backgroundColor: colors.background,
  },
  body: { gap: space.sm },
  center: { textAlign: "center" },
  actions: { gap: space.sm },
});
