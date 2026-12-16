import { useCallback, useEffect, useState } from "react";

const KEY = "famy.guestZoneId";

/** The area a signed-out visitor picked to browse providers (this browser only). */
export function readGuestZoneId(): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(KEY);
  } catch {
    return null;
  }
}

export function writeGuestZoneId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(KEY, id);
    else window.localStorage.removeItem(KEY);
  } catch {
    // Storage blocked: the choice lasts for this page only.
  }
}

/** Read after mount so server and first client render match. */
export function useGuestZoneId(): [string | null, (id: string | null) => void] {
  const [zone, setZone] = useState<string | null>(null);
  useEffect(() => {
    setZone(readGuestZoneId());
  }, []);
  const update = useCallback((id: string | null) => {
    setZone(id || null);
    writeGuestZoneId(id || null);
  }, []);
  return [zone, update];
}
