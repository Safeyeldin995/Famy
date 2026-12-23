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

  useEffect(() => {
    if (urlValue === synced.current) return;
    synced.current = urlValue;
    setText(urlValue);
  }, [urlValue]);

  useEffect(() => {
    if (text === synced.current) return;
    const id = window.setTimeout(() => {
      synced.current = text;
      writeRef.current(text);
    }, delayMs);
    return () => window.clearTimeout(id);
  }, [text, delayMs]);

  return [text, setText] as const;
}
