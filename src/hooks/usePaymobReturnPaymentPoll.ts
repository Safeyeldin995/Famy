import { useEffect, useRef, useState } from "react";

const MAX_TRIES = 10;
const INTERVAL_MS = 3000;

/**
 * After a Paymob card redirect (`?paymob_return=1`) the webhook may land a few
 * seconds later: refetch the payment every 3s (10 tries) until `settled`.
 * Returns `polling: true` while it is still checking.
 */
export function usePaymobReturnPaymentPoll(
  paymobReturn: "1" | undefined,
  refetch: () => Promise<unknown>,
  settled = false,
): { polling: boolean } {
  const settledRef = useRef(settled);
  settledRef.current = settled;
  const [finished, setFinished] = useState(false);

  useEffect(() => {
    if (paymobReturn !== "1") return;
    let cancelled = false;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    setFinished(false);

    const run = async () => {
      if (cancelled) return;
      if (settledRef.current || tries >= MAX_TRIES) {
        setFinished(true);
        return;
      }
      tries += 1;
      await refetch();
      if (cancelled) return;
      if (tries < MAX_TRIES && !settledRef.current) {
        timer = setTimeout(() => void run(), INTERVAL_MS);
      } else {
        setFinished(true);
      }
    };

    void run();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [paymobReturn, refetch]);

  return { polling: paymobReturn === "1" && !settled && !finished };
}
