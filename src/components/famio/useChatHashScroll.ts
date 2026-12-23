import { useEffect, type RefObject } from "react";

const SETTLE_MS = 5_000;
const USER_INPUT = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

/**
 * Chat links (notifications, emails) open the booking page at `#chat`. Keep the
 * chat in view while the page above it is still loading, until the person
 * touches the page. "nearest" scrolls only as far as needed, so what is right
 * above the chat (the join button) stays visible.
 */
export function useChatHashScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    if (window.location.hash !== "#chat") return;
    const scroll = () => ref.current?.scrollIntoView({ block: "nearest" });
    scroll();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(scroll);
    // <body> has height: 100% (styles.css) and never resizes, so watch what is inside it.
    for (let el = ref.current; el && el !== document.body; el = el.parentElement) observer.observe(el);
    const stop = () => {
      observer.disconnect();
      window.clearTimeout(timer);
      for (const type of USER_INPUT) window.removeEventListener(type, stop);
    };
    const timer = window.setTimeout(stop, SETTLE_MS);
    for (const type of USER_INPUT) window.addEventListener(type, stop, { passive: true });
    return stop;
  }, [ref]);
}
