import { describe, expect, it, vi } from "vitest";
import { goBackOrHome } from "../customerHistoryBack";

describe("goBackOrHome", () => {
  it("uses browser history when the stack has a prior page", () => {
    const back = vi.fn();
    const navigate = vi.fn();
  vi.stubGlobal("window", { history: { length: 3 } });
    goBackOrHome({ history: { back } }, navigate);
    expect(back).toHaveBeenCalledOnce();
    expect(navigate).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });

  it("navigates home when this is the only history entry", () => {
    const back = vi.fn();
    const navigate = vi.fn();
    vi.stubGlobal("window", { history: { length: 1 } });
    goBackOrHome({ history: { back } }, navigate, "/home");
    expect(back).not.toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith({ to: "/home" });
    vi.unstubAllGlobals();
  });
});