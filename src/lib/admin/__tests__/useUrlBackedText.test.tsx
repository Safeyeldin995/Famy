import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useUrlBackedText } from "../useUrlBackedText";

describe("useUrlBackedText", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = (initial: string) => {
    const write = vi.fn();
    const hook = renderHook(({ url }) => useUrlBackedText(url, write), {
      initialProps: { url: initial },
    });
    return { write, hook };
  };

  it("writes typed text to the URL after the pause", () => {
    const { write, hook } = setup("");
    act(() => hook.result.current[1]("abc"));
    expect(write).not.toHaveBeenCalled();
    act(() => vi.advanceTimersByTime(300));
    expect(write).toHaveBeenCalledWith("abc");
  });

  it("does not write typed text back after the URL is cleared from elsewhere", () => {
    const { write, hook } = setup("abc");
    act(() => hook.result.current[1]("abcd"));
    // A sidebar click or global search clears the URL before the pause ends.
    hook.rerender({ url: "" });
    act(() => vi.advanceTimersByTime(1000));
    expect(write).not.toHaveBeenCalled();
    expect(hook.result.current[0]).toBe("");
  });

  it("shows a value set from elsewhere and does not echo it back", () => {
    const { write, hook } = setup("");
    hook.rerender({ url: "8f1c" });
    act(() => vi.advanceTimersByTime(1000));
    expect(hook.result.current[0]).toBe("8f1c");
    expect(write).not.toHaveBeenCalled();
  });
});
