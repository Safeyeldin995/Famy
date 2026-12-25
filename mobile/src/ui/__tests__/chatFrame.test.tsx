import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useRef: (current: unknown) => ({ current }),
}));
vi.mock("react-native", () => ({ Platform: phone, StyleSheet: { create: (s: unknown) => s } }));
vi.mock("react-native-keyboard-controller", () => ({ KeyboardAvoidingView: "keyboard" }));
vi.mock("react-native-safe-area-context", () => ({ SafeAreaView: "safe" }));

import { ChatFrame, chatListInset, useKeepLastMessage } from "../chat/ChatFrame";

/** An iPhone 17 with the keyboard open, in points. */
const SCREEN = 874;
const TOP = 62;
const HOME_INDICATOR = 34;
const KEYBOARD = 335;

/** The room between the message box and the keyboard (negative: the keyboard covers the box). */
function gap() {
  const outer = ChatFrame({ children: null }).props;
  const inner = outer.children.props;
  // KeyboardAvoidingView of react-native-keyboard-controller 1.22, behavior "padding": y and
  // height are its own layout, and its padding replaces the padding in its style.
  expect(outer.edges).toEqual(["top", "bottom"]);
  expect(inner.behavior).toBe("padding");
  const y = TOP;
  const height = SCREEN - TOP - HOME_INDICATOR;
  const keyboardY = SCREEN - KEYBOARD - (inner.keyboardVerticalOffset ?? 0);
  const padding = Math.max(y + height - keyboardY, 0);
  return SCREEN - KEYBOARD - (y + height - padding);
}

const layout = (height: number) => ({ nativeEvent: { layout: { height } } }) as never;

beforeEach(() => void (phone.OS = "ios"));

describe("a chat on iPhone", () => {
  it("puts the message box right on the keyboard", () => {
    expect(gap()).toBe(0);
  });

  it("keeps no room in the keyboard view itself, which would lose it while closed", () => {
    const { style } = ChatFrame({ children: null }).props.children.props;
    expect(Object.keys(style).filter((key) => /padding|margin/.test(key))).toEqual([]);
  });

  it("scrolls to the last message when the list gets shorter, and only then", () => {
    const scrollToEnd = vi.fn();
    const onLayout = useKeepLastMessage({ current: { scrollToEnd } as never })!;
    onLayout(layout(600));
    onLayout(layout(600));
    expect(scrollToEnd).not.toHaveBeenCalled();
    onLayout(layout(300));
    expect(scrollToEnd).toHaveBeenCalledOnce();
    onLayout(layout(600));
    expect(scrollToEnd).toHaveBeenCalledOnce();
  });

  it("does not leave the home indicator's room under the messages as well", () => {
    expect(chatListInset(HOME_INDICATOR)).toBe(0);
  });
});

it("leaves Android as it was", () => {
  phone.OS = "android";
  const inner = ChatFrame({ children: null }).props.children.props;
  expect([inner.behavior, inner.keyboardVerticalOffset ?? 0]).toEqual([undefined, 0]);
  expect(useKeepLastMessage({ current: null })).toBeUndefined();
  expect(chatListInset(24)).toBe(24);
});

it.each(["(customer)/chat/[id].tsx", "(provider)/pro-chat/[id].tsx"])("%s uses it", (file) => {
  const screen = readFileSync(path.resolve(__dirname, "../../app", file), "utf8");
  expect(screen).toContain("<ChatFrame>");
  expect(screen).toContain("onLayout={keepLastMessage}");
  expect(screen).not.toMatch(/KeyboardAvoidingView|keyboardVerticalOffset/);
});
