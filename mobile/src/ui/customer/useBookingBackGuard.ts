import { useCallback, useEffect, useRef } from "react";
import { Alert, BackHandler } from "react-native";
import { router, useFocusEffect, useNavigation } from "expo-router";
import { useTranslation } from "react-i18next";
import { bookingBackAction, isUserBackAction } from "@/lib/bookingBack";

type BeforeRemoveEvent = {
  preventDefault: () => void;
  data: { action: { type?: string } };
};

/**
 * Routes the system back button through the booking steps (issue 793). Returns `goBack`
 * for the header arrow so both back paths behave the same.
 */
export function useBookingBackGuard(options: {
  step: number;
  setStep: (step: number) => void;
  hasChoices: boolean;
  busy: boolean;
}) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const latest = useRef(options);
  latest.current = options;
  const allowExit = useRef(false);

  const confirmExit = (leave: () => void) => {
    Alert.alert(t("bookFlow.exitTitle"), t("bookFlow.exitBody"), [
      { text: t("bookFlow.exitKeep"), style: "cancel" },
      {
        text: t("bookFlow.exitLeave"),
        style: "destructive",
        onPress: () => {
          allowExit.current = true;
          leave();
        },
      },
    ]);
  };

  useEffect(() => {
    const unsubscribe = navigation.addListener(
      "beforeRemove" as never,
      ((e: BeforeRemoveEvent) => {
        if (allowExit.current || !isUserBackAction(e.data?.action?.type)) return;
        const { step, setStep, hasChoices, busy } = latest.current;
        if (busy) {
          e.preventDefault();
          return;
        }
        const action = bookingBackAction(step, hasChoices);
        if (action.type === "exit") return;
        e.preventDefault();
        if (action.type === "step") setStep(action.to);
        else confirmExit(() => navigation.dispatch(e.data.action as never));
      }) as never,
    );
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  // Android hardware/gesture back: intercept it before the navigator sees it. The
  // beforeRemove listener alone did not stop the native stack from popping the screen
  // (emulator run 47531625842, journey 15), so this is the primary guard on Android.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener("hardwareBackPress", () => {
        if (allowExit.current) return false;
        const { step, setStep, hasChoices, busy } = latest.current;
        if (busy) return true;
        const action = bookingBackAction(step, hasChoices);
        if (action.type === "exit") return false;
        if (action.type === "step") setStep(action.to);
        else
          confirmExit(() =>
            navigation.canGoBack() ? navigation.goBack() : router.navigate("/home"),
          );
        return true;
      });
      return () => sub.remove();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [navigation]),
  );

  /** Header arrow: same rules as the system back button. */
  const goBack = () => {
    const { step, setStep, hasChoices, busy } = latest.current;
    if (busy) return;
    const action = bookingBackAction(step, hasChoices);
    if (action.type === "step") setStep(action.to);
    else if (action.type === "confirmExit")
      confirmExit(() => (navigation.canGoBack() ? navigation.goBack() : router.navigate("/home")));
    else {
      allowExit.current = true;
      if (navigation.canGoBack()) navigation.goBack();
      else router.navigate("/home");
    }
  };

  return { goBack, allowExit };
}
