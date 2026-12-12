import { describe, expect, it, vi } from "vitest";
import { flushQueuedTap, type TapQueue } from "../pushTapQueue";

describe("flushQueuedTap", () => {
  it("waits while signed in with an unknown workspace", () => {
    const q: TapQueue = { current: "/b/1" };
    const deliver = vi.fn();
    expect(flushQueuedTap(q, { signedIn: true, workspace: null }, deliver)).toBe(false);
    expect(deliver).not.toHaveBeenCalled();
    expect(q.current).toBe("/b/1");
  });
  it("delivers once when the workspace is known", () => {
    const q: TapQueue = { current: "/b/1" };
    const deliver = vi.fn();
    expect(flushQueuedTap(q, { signedIn: true, workspace: "customer" }, deliver)).toBe(true);
    expect(flushQueuedTap(q, { signedIn: true, workspace: "customer" }, deliver)).toBe(false);
    expect(deliver).toHaveBeenCalledTimes(1);
    expect(deliver).toHaveBeenCalledWith("/b/1");
  });
  it("delivers when signed out", () => {
    const q: TapQueue = { current: "/b/1" };
    const deliver = vi.fn();
    expect(flushQueuedTap(q, { signedIn: false, workspace: null }, deliver)).toBe(true);
  });
  it("does nothing with an empty queue", () => {
    const deliver = vi.fn();
    expect(
      flushQueuedTap({ current: null }, { signedIn: true, workspace: "provider" }, deliver),
    ).toBe(false);
  });
});
