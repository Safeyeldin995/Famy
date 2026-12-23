import { useEffect, useRef, useState } from "react";

/**
 * A search box whose value lives in the URL. Typing updates the box at once and
 * writes the URL after a short pause; a URL change from elsewhere (global
 * search, a sidebar click, back/forward) replaces what the box shows.
 */
export function useUrlBackedText(
  urlValue: string,
  write: (value: string) => void,
  delayMs = 300,
): readonly [string, (value: string) => void] {
  const [text, setText] = useState(urlValue);
  // The last value this box wrote (or read), so its own URL write is not read back as a change.
  const synced = useRef(urlValue);
  const writeRef = useRef(write);
  writeRef.current = write;
  // The pending write, cancelled when the URL changes from elsewhere: it must not
  // put back text that a sidebar click or global search has just replaced or cleared.
  const timer = useRef<number | null>(null);
  const cancel = () => {
    if (timer.current != null) window.clearTimeout(timer.current);
    timer.current = null;
  };

  useEffect(() => {
    if (urlValue === synced.current) return;
    cancel();
    synced.current = urlValue;
    setText(urlValue);
  }, [urlValue]);

  useEffect(() => {
    if (text === synced.current) return;
    const base = synced.current;
    const id = window.setTimeout(() => {
      timer.current = null;
      // The URL moved on while this write waited: drop it.
      if (synced.current !== base) return;
      synced.current = text;
      writeRef.current(text);
    }, delayMs);
    timer.current = id;
    return () => {
      window.clearTimeout(id);
      if (timer.current === id) timer.current = null;
    };
  }, [text, delayMs]);

  return [text, setText] as const;
}
