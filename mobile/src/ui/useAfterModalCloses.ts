import { useEffect, useRef } from "react";
import { Platform } from "react-native";

/**
 * For a Modal whose button closes it and opens something else (a sheet, the in-app browser). iOS
 * refuses to present while a Modal is still closing and nothing tries again, so there `openNext`
 * waits for `onDismiss`: put it on the closing Modal. Android has no `onDismiss` and opens at once.
 */
export function useAfterModalCloses(visible: boolean) {
  const next = useRef<(() => void) | null>(null);
  useEffect(() => void (visible && (next.current = null)), [visible]); // opened again: forget it
  return {
    openNext: (open: () => void) => {
      if (Platform.OS === "ios") next.current = open;
      else open();
    },
    onDismiss: () => {
      const open = next.current;
      next.current = null;
      open?.();
    },
  };
}
