import { describe, expect, it } from "vitest";
import { renderHook, act } from "@testing-library/react";
import { useEffect, useRef, useState } from "react";

/** Mirrors book.providerId schedule init: one auto date apply when the when-step opens. */
function useWhenScheduleDate(
  stepKey: string,
  firstBookable: Date | null,
  fetching: boolean,
  loading: boolean,
  userPicked: boolean,
) {
  const [date, setDate] = useState<Date | null>(null);
  const initRef = useRef(false);
  const userPickedRef = useRef(userPicked);
  userPickedRef.current = userPicked;

  useEffect(() => {
    if (stepKey !== "when") {
      initRef.current = false;
      return;
    }
    if (userPickedRef.current || initRef.current || loading || fetching) return;
    initRef.current = true;
    if (firstBookable) {
      setDate(firstBookable);
      return;
    }
    if (!date) {
      setDate(new Date(2030, 0, 1));
    }
  }, [stepKey, firstBookable, fetching, loading, date]);

  return { date };
}

describe("first bookable day init", () => {
  it("does not jump after the first bookable day was applied", () => {
    const tomorrow = new Date(2030, 0, 2);
    const { result, rerender } = renderHook(
      ({ bookable, fetching, loading }) =>
        useWhenScheduleDate("when", bookable, fetching, loading, false),
      { initialProps: { bookable: null as Date | null, fetching: true, loading: true } },
    );
    act(() => {
      rerender({ bookable: tomorrow, fetching: false, loading: false });
    });
    expect(result.current.date?.toDateString()).toBe(tomorrow.toDateString());
    const stuck = new Date(2030, 0, 5);
    act(() => {
      rerender({ bookable: stuck, fetching: false, loading: false });
    });
    expect(result.current.date?.toDateString()).toBe(tomorrow.toDateString());
  });
});