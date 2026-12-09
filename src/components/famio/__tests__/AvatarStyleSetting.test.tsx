import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { AvatarStyleSetting } from "../AvatarStyleSetting";

const state = vi.hoisted(() => ({ mutate: vi.fn() }));
vi.mock("@/lib/db/avatar-style-queries", () => ({
  useUpdateAvatarStyle: () => ({ mutate: state.mutate, isPending: false }),
}));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => {
  cleanup();
  state.mutate.mockReset();
});

it("offers man, woman and first letter with the current choice selected", () => {
  render(<AvatarStyleSetting value="female" name="منى" hasPhoto={false} />);
  expect(screen.getByTestId("avatar-style-male").getAttribute("aria-checked")).toBe("false");
  expect(screen.getByTestId("avatar-style-female").getAttribute("aria-checked")).toBe("true");
  expect(screen.getByTestId("avatar-style-initial").textContent).toContain("م");
  expect(screen.queryByTestId("avatar-style-photo-note")).toBeNull();
});

it("saves a new choice at once and ignores the current one", () => {
  render(<AvatarStyleSetting value={null} name="Sam" hasPhoto />);
  expect(screen.getByTestId("avatar-style-photo-note")).toBeTruthy();
  fireEvent.click(screen.getByTestId("avatar-style-male"));
  expect(state.mutate).toHaveBeenCalledWith("male", expect.any(Object));
  cleanup();
  render(<AvatarStyleSetting value="male" name="Sam" hasPhoto={false} />);
  fireEvent.click(screen.getByTestId("avatar-style-male"));
  expect(state.mutate).toHaveBeenCalledTimes(1);
});
