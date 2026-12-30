import { beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: phone }));

import { pageEdges } from "../pageEdges";

const page = { tab: false, header: true, headerBleed: false, footer: false };
beforeEach(() => void (phone.OS = "ios"));

it.each([
  ["the profile tab", { tab: true, headerBleed: true }, []],
  ["the provider home tab", { tab: true }, ["top"]],
  ["a booking step", { footer: true }, ["top"]],
  ["a page with nothing at the bottom", {}, ["top", "bottom"]],
  ["a page with a full header and nothing at the bottom", { headerBleed: true }, ["bottom"]],
])("iPhone leaves the bottom room once on %s", (_name, props, edges) => {
  expect(pageEdges({ ...page, ...props })).toEqual(edges);
});

/** What Page.tsx did on both phones before. */
const before = (p: typeof page) =>
  p.header
    ? p.headerBleed
      ? p.footer
        ? []
        : ["bottom"]
      : ["top", "bottom"]
    : p.tab
      ? ["top"]
      : p.footer
        ? ["top"]
        : ["bottom"];
const flags = [false, true];
const everyPage = flags.flatMap((tab) =>
  flags.flatMap((header) =>
    flags.flatMap((headerBleed) => flags.map((footer) => ({ tab, header, headerBleed, footer }))),
  ),
);

it("leaves the bottom room once on Android when a tab or footer is present", () => {
  phone.OS = "android";
  for (const p of everyPage) {
    const covered = p.tab || p.footer;
    const top: string[] = p.header ? (p.headerBleed ? [] : ["top"]) : [];
    const expected = !p.header
      ? p.tab || p.footer
        ? ["top"]
        : ["bottom"]
      : covered
        ? top
        : [...top, "bottom"];
    expect(pageEdges(p)).toEqual(expected);
  }
});

it("leaves iPhone pages with nothing at the bottom, or no header, as they were", () => {
  for (const p of everyPage)
    if (!p.header || (!p.tab && !p.footer)) expect(pageEdges(p)).toEqual(before(p));
});
