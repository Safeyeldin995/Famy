import type { ComponentRef, RefObject } from "react";
import { Dimensions, View } from "react-native";
import type { KeyboardAwareScrollViewRef } from "react-native-keyboard-controller";
import { KEYBOARD_PRIMARY_STICKY_RESERVE } from "@/ui/keyboardFormConstants";

/** Scroll a vertical ScrollView so `anchor` sits comfortably inside the viewport. */
export function scrollAnchorIntoView(
  scrollRef: RefObject<KeyboardAwareScrollViewRef | null>,
  anchor: ComponentRef<typeof View>,
  scrollY: number,
  padding = 48,
): void {
  const scroll = scrollRef.current;
  if (!scroll) return;
  anchor.measureInWindow((_ax: number, ay: number, _aw: number, ah: number) => {
    const winH = Dimensions.get("window").height;
    const top = padding;
    const bottom = winH - KEYBOARD_PRIMARY_STICKY_RESERVE - padding;
    if (ay >= top && ay + ah <= bottom) return;
    const delta = ay < top ? ay - top : ay + ah - bottom;
    scroll.scrollTo({ y: Math.max(0, scrollY + delta), animated: true });
  });
}