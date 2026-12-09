import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ProfileAvatar } from "../ProfileAvatar";
const state = vi.hoisted(() => ({ url: null as string | null }));
vi.mock("@/lib/db/queries", () => ({ useAvatarUrl: () => ({ data: state.url }) }));
afterEach(() => {
  cleanup();
  state.url = null;
});
const artKind = () => document.querySelector("[data-avatar-art]")?.getAttribute("data-avatar-art");
it.each(["h-11 w-11 rounded-full", "h-12 w-12 shrink-0 rounded-xl"])(
  "keeps the picture visible until loading succeeds and restores it onError (%s)",
  (className) => {
    state.url = "/customer.png";
    const { rerender } = render(<ProfileAvatar decorative={false} avatarStyle="female" name="Mona" src="stored-path" className={className} />);
    const image = screen.getByRole("img", { name: "Mona" });
    expect(artKind()).toBe("female");
    expect((image as HTMLImageElement).style.opacity).toBe("0");
    fireEvent.load(image);
    expect(artKind()).toBeUndefined();
    expect((image as HTMLImageElement).style.opacity).toBe("1");
    fireEvent.error(image);
    expect(screen.getByRole("img", { name: "Mona" }).getAttribute("data-avatar-art")).toBe("female");
    expect(document.querySelector("img")).toBeNull();
    state.url = "/replacement.png";
    rerender(<ProfileAvatar decorative={false} avatarStyle="female" name="Mona" src="replacement" className={className} />);
    expect((screen.getByRole("img", { name: "Mona" }) as HTMLImageElement).style.opacity).toBe("0");
    fireEvent.error(screen.getByRole("img", { name: "Mona" }));
    expect(screen.getByRole("img", { name: "Mona" }).getAttribute("data-avatar-art")).toBe("female");
  },
);
it("prefers a local preview over the stored photo", () => {
  state.url = "/synthetic-avatar.png";
  render(<ProfileAvatar decorative={false} name="منى" src="stored-path" preview="blob:synthetic" />);
  expect(screen.getByRole("img", { name: "منى" }).getAttribute("src")).toBe("blob:synthetic");
});

it("hides decorative avatars from screen readers and gives loaded images a solid background", () => {
  state.url = "/transparent.png";
  const { container } = render(<ProfileAvatar avatarStyle="male" name="Mona" />);
  const image = container.querySelector("img")!;
  expect(image.alt).toBe("");
  expect(image.getAttribute("aria-hidden")).toBe("true");
  expect(image.classList.contains("bg-white")).toBe(true);
  expect(screen.queryByRole("img")).toBeNull();
  fireEvent.load(image);
  expect(artKind()).toBeUndefined();
  fireEvent.error(image);
  expect(artKind()).toBe("male");
});

it("shows a neutral silhouette when no gender is stored, never a guessed one", () => {
  const { rerender } = render(<ProfileAvatar decorative={false} name="منى" />);
  const art = screen.getByRole("img", { name: "منى" });
  expect(art.getAttribute("data-avatar-art")).toBe("neutral");
  expect(art.textContent).toBe("");
  rerender(<ProfileAvatar decorative={false} name="منى" avatarStyle="unknown" />);
  expect(screen.getByRole("img", { name: "منى" }).getAttribute("data-avatar-art")).toBe("neutral");
  // The retired first-letter choice shows the silhouette, not a letter.
  rerender(<ProfileAvatar decorative={false} name="منى" avatarStyle="initial" />);
  expect(screen.getByRole("img", { name: "منى" }).getAttribute("data-avatar-art")).toBe("neutral");
  expect(screen.queryByText("م")).toBeNull();
});

it.each(["male", "female"] as const)("shows the %s character from sign-up until a photo loads", (style) => {
  const { rerender } = render(<ProfileAvatar decorative={false} name="Sam" avatarStyle={style} />);
  expect(screen.getByRole("img", { name: "Sam" }).getAttribute("data-avatar-art")).toBe(style);
  state.url = "/photo.png";
  rerender(<ProfileAvatar decorative={false} name="Sam" avatarStyle={style} src="stored-path" />);
  const image = document.querySelector("img")!;
  fireEvent.load(image);
  expect(document.querySelector("[data-avatar-art]")).toBeNull();
  expect(screen.getByRole("img", { name: "Sam" }).tagName).toBe("IMG");
});
