// @vitest-environment jsdom
/** Only a nurse is shown as licensed, in the form that matches the provider's gender. */
import { createElement, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import { flushSync } from "react-dom";
import { expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ View: "div" }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("../Text", () => ({
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
}));
vi.mock("../theme", () => ({ colors: {}, radius: {}, space: {} }));

async function shown(props: {
  careType: "nurse" | "companion" | null;
  licensed: boolean;
  gender: string | null;
}) {
  const { ElderCareLicensedBadge } = await import("../customer/ElderCareTypeLabel");
  const el = document.createElement("div");
  const root = createRoot(el);
  flushSync(() => root.render(createElement(ElderCareLicensedBadge, props)));
  const text = el.textContent;
  root.unmount();
  return text;
}

it("shows a licensed nurse by gender", async () => {
  const nurse = { careType: "nurse", licensed: true } as const;
  expect(await shown({ ...nurse, gender: "female" })).toBe("elderCareBooking.licensedBadgeFemale");
  expect(await shown({ ...nurse, gender: "male" })).toBe("elderCareBooking.licensedBadgeMale");
  expect(await shown({ ...nurse, gender: null })).toBe("elderCareBooking.licensedBadge");
});

it("never shows a companion or an unverified nurse as licensed", async () => {
  expect(await shown({ careType: "companion", licensed: true, gender: "male" })).toBe("");
  expect(await shown({ careType: null, licensed: true, gender: null })).toBe("");
  expect(await shown({ careType: "nurse", licensed: false, gender: null })).toBe("");
});
