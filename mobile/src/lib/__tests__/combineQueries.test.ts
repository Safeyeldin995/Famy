import { describe, expect, it, vi } from "vitest";
import { combineQueries } from "@/ui/combineQueries";

const q = (o: Partial<{ isError: boolean; isLoading: boolean }> = {}) => ({
  isError: false,
  isLoading: false,
  refetch: vi.fn(async () => undefined),
  ...o,
});

describe("combineQueries", () => {
  it("is loading while any query loads", () => {
    expect(combineQueries([q(), q({ isLoading: true })]).isLoading).toBe(true);
  });
  it("ignores a disabled query that is only pending", () => {
    const disabled = { ...q(), isPending: true };
    expect(combineQueries([q(), disabled]).isLoading).toBe(false);
  });
  it("reports an error over loading and retries only the failed queries", async () => {
    const ok = q();
    const bad = q({ isError: true });
    const loading = q({ isLoading: true });
    const c = combineQueries([ok, bad, loading]);
    expect(c.isError).toBe(true);
    expect(c.isLoading).toBe(false);
    await c.refetch();
    expect(bad.refetch).toHaveBeenCalledTimes(1);
    expect(ok.refetch).not.toHaveBeenCalled();
    expect(loading.refetch).not.toHaveBeenCalled();
  });
});
