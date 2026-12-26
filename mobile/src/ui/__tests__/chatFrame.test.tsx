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

/** The list at `y` while `height` tall, over 2000 points of messages. */
const scroll = (y: number, height: number) =>
  ({
    nativeEvent: {
      contentOffset: { y },
      contentSize: { height: 2000 },
      layoutMeasurement: { height },
    },
  }) as never;

function useChat() {
  const scrollToEnd = vi.fn();
  const handlers = useKeepLastMessage({ current: { scrollToEnd } as never });
  return {
    onLayout: handlers.onLayout,
    onScroll: handlers.onScroll!,
    onContentSizeChange: handlers.onContentSizeChange!,
    followNextMessage: handlers.followNextMessage!,
    scrollToEnd,
  };
}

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
    const { onLayout, scrollToEnd } = useChat();
    onLayout(layout(600));
    onLayout(layout(600));
    expect(scrollToEnd).not.toHaveBeenCalled();
    onLayout(layout(300));
    expect(scrollToEnd).toHaveBeenCalledOnce();
    onLayout(layout(600));
    expect(scrollToEnd).toHaveBeenCalledOnce();
  });

  it("follows new content only near the end or after send", () => {
    const { onScroll, onContentSizeChange, followNextMessage, scrollToEnd } = useChat();
    onScroll(scroll(1400, 600));
    onScroll(scroll(1000, 600));
    onContentSizeChange();
    expect(scrollToEnd).not.toHaveBeenCalled();
    onScroll(scroll(1650, 600));
    onContentSizeChange();
    expect(scrollToEnd).toHaveBeenCalledOnce();
    scrollToEnd.mockClear();
    onScroll(scroll(1400, 600));
    followNextMessage();
    expect(scrollToEnd).toHaveBeenCalledOnce();
  });

  it("does not move someone who scrolled up to older messages", () => {
    const { onLayout, onScroll, scrollToEnd } = useChat();
    onLayout(layout(600));
    onScroll(scroll(1400, 600));
    onScroll(scroll(1000, 600));
    onLayout(layout(580));
    onScroll(scroll(1000, 580));
    onLayout(layout(300));
    expect(scrollToEnd).not.toHaveBeenCalled();
    // Back near the end, the chat is followed again.
    onScroll(scroll(1650, 300));
    onLayout(layout(280));
    expect(scrollToEnd).toHaveBeenCalledOnce();
  });

  it("follows to the end through every step of the keyboard opening", () => {
    const { onLayout, onScroll, scrollToEnd } = useChat();
    onLayout(layout(600));
    onScroll(scroll(1400, 600));
    onScroll(scroll(1350, 600));
    onLayout(layout(450));
    // Reported before the scroll to the end has run: further from the end, but not by the person.
    onScroll(scroll(1350, 450));
    onLayout(layout(300));
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });

  it("does not leave the home indicator's room under the messages as well", () => {
    expect(chatListInset(HOME_INDICATOR)).toBe(0);
  });
});

it("leaves Android as it was", () => {
  phone.OS = "android";
  const inner = ChatFrame({ children: null }).props.children.props;
  expect([inner.behavior, inner.keyboardVerticalOffset ?? 0]).toEqual([undefined, 0]);
  const android = useKeepLastMessage({ current: null });
  expect(android.onLayout).toBeUndefined();
  expect(android.onScroll).toBeTypeOf("function");
  expect(android.onContentSizeChange).toBeTypeOf("function");
  expect(chatListInset(24)).toBe(24);
});

it.each(["(customer)/chat/[id].tsx", "(provider)/pro-chat/[id].tsx"])("%s uses it", (file) => {
  const screen = readFileSync(path.resolve(__dirname, "../../app", file), "utf8");
  expect(screen).toContain("<ChatFrame>");
  expect(screen).toContain("{...keepLastMessage}");
  expect(screen).toContain("followNextMessage()");
  expect(screen).not.toMatch(/onContentSizeChange=\{\(\) => list\.current\?\.scrollToEnd/);
  expect(screen).not.toMatch(/KeyboardAvoidingView|keyboardVerticalOffset/);
});
