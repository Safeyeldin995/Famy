// @vitest-environment jsdom
/**
 * iOS refuses to present anything while a Modal is still closing, and React Native never tries
 * again: the report sheet stayed away for good, and so did the legal pages. What a menu opens
 * must wait until the menu is gone (`onDismiss`, which exists on iOS only).
 */
import { act, createElement, Fragment, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
const menu = vi.hoisted(() => ({
  visible: false,
  onDismiss: undefined as (() => void) | undefined,
}));
const openLegalPage = vi.hoisted(() => vi.fn());

type Props = {
  children?: ReactNode;
  accessibilityLabel?: string;
  label?: string;
  onPress?: () => void;
};
function button({ children, accessibilityLabel, label, onPress }: Props) {
  return createElement(
    "div",
    {
      "data-label": accessibilityLabel ?? label,
      onClick: (e: { stopPropagation: () => void }) => (e.stopPropagation(), onPress?.()),
    },
    children,
  );
}
function box({ children }: Props) {
  return createElement("div", null, children);
}

vi.mock("react-native", () => ({
  Platform: phone,
  Alert: { alert: vi.fn() },
  Modal: (props: { visible: boolean; onDismiss?: () => void; children?: ReactNode }) => {
    Object.assign(menu, { visible: props.visible, onDismiss: props.onDismiss });
    return props.visible ? createElement(Fragment, null, props.children) : null;
  },
  Pressable: button,
  View: box,
  StyleSheet: { create: (s: unknown) => s, absoluteFill: {} },
}));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ar" } }),
}));
vi.mock("lucide-react-native", () => ({
  Globe: () => null,
  LogOut: () => null,
  MoreHorizontal: () => null,
  MoreVertical: () => null,
}));
vi.mock("expo-router", () => ({ router: { push: vi.fn(), replace: vi.fn() } }));
vi.mock("@/lib/ugcQueries", () => ({ useBlockChatConversation: () => ({ mutate: vi.fn() }) }));
vi.mock("@/lib/legalLinks", () => ({ openLegalPage }));
vi.mock("@/lib/i18n", () => ({ applyDirection: vi.fn(), saveLanguage: vi.fn() }));
vi.mock("@/lib/reloadApp", () => ({ reloadApp: vi.fn() }));
vi.mock("@/lib/push", () => ({ signOutWithPushRevoke: vi.fn() }));
vi.mock("@/ui/Page", () => ({ Row: button, ActionError: () => null }));
vi.mock("@/ui/Button", () => ({ Button: button }));
vi.mock("@/ui/Text", () => ({ Text: box }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, shadow: {}, space: {} }));
vi.mock("../ugc/UgcReportSheet", () => ({
  UgcReportSheet: ({ visible }: { visible: boolean }) =>
    visible ? createElement("div", { "data-label": "report-sheet" }) : null,
}));

import { ProviderAccountMenu } from "../provider/ProviderAccountMenu";
import { ChatThreadSafetyMenu } from "../ugc/ChatThreadSafetyMenu";

let root: Root;
const find = (label: string) => document.querySelector<HTMLElement>(`[data-label="${label}"]`);
const tap = (label: string) => act(async () => find(label)!.click());
const menuIsGone = () => act(async () => menu.onDismiss?.());

async function open(screen: ReactNode, opener: string) {
  const el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  await act(async () => root.render(screen));
  await tap(opener);
  expect(menu.visible).toBe(true);
}
const openChatMenu = () =>
  open(<ChatThreadSafetyMenu conversationId="c1" afterBlockTo="/messages" />, "ugc.chatActions");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  phone.OS = "ios";
  openLegalPage.mockClear();
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("iPhone: the report sheet opens once the chat menu is gone, not before", async () => {
  await openChatMenu();
  await tap("ugc.reportThread");
  expect(menu.visible).toBe(false);
  expect(find("report-sheet")).toBeNull();
  await menuIsGone();
  expect(find("report-sheet")).not.toBeNull();
});

it("iPhone: closing the chat menu any other way opens no report", async () => {
  await openChatMenu();
  await tap("common.close");
  await menuIsGone();
  expect(find("report-sheet")).toBeNull();
});

it("iPhone: a report left waiting is forgotten when the chat menu opens again", async () => {
  await openChatMenu();
  await tap("ugc.reportThread");
  await tap("ugc.chatActions");
  await tap("common.close");
  await menuIsGone();
  expect(find("report-sheet")).toBeNull();
});

it("the chat menu's choices are inside no other button, which would hide them from VoiceOver", async () => {
  await openChatMenu();
  for (const choice of ["ugc.reportThread", "ugc.blockUser"])
    expect(find(choice)!.parentElement!.closest("[data-label]")).toBeNull();
});

it("a tap on the chat menu's empty area does nothing", async () => {
  await openChatMenu();
  await act(async () => find("ugc.reportThread")!.parentElement!.click());
  expect(menu.visible).toBe(true);
  await menuIsGone();
  expect(find("report-sheet")).toBeNull();
});

it("Android: the report sheet opens at once", async () => {
  phone.OS = "android";
  await openChatMenu();
  await tap("ugc.reportThread");
  expect(menu.visible).toBe(false);
  expect(find("report-sheet")).not.toBeNull();
});

it.each([
  ["profile.terms", "/terms"],
  ["profile.privacy", "/privacy"],
])("iPhone: %s opens once, when the account menu is gone", async (row, page) => {
  await open(<ProviderAccountMenu />, "pro.nav.profile");
  await tap(row);
  expect(menu.visible).toBe(false);
  expect(openLegalPage).not.toHaveBeenCalled();
  await menuIsGone();
  await tap("pro.nav.profile");
  await tap("common.cancel");
  await menuIsGone();
  expect(openLegalPage.mock.calls).toEqual([[page, "ar"]]);
});

it("Android: a legal page opens at once", async () => {
  phone.OS = "android";
  await open(<ProviderAccountMenu />, "pro.nav.profile");
  await tap("profile.terms");
  expect(openLegalPage).toHaveBeenCalledExactlyOnceWith("/terms", "ar");
});
