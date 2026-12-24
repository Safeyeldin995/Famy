// @vitest-environment jsdom
/** The app asks the account owner's age once, before an online lesson for themselves. */
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { memberAgeToDate } from "@shared/familyMemberAge";

type HostProps = { children?: ReactNode; testID?: string };
type FieldProps = { testID?: string; value: string; onChangeText: (text: string) => void };
type ButtonProps = { label: string; testID?: string; disabled?: boolean; onPress: () => void };
const type = vi.hoisted(() => ({ into: (_text: string) => undefined as void }));
const host = (tag: string) => (p: HostProps) =>
  createElement(tag, { "data-testid": p.testID }, p.children);

vi.mock("react-native", () => ({ View: host("div"), Pressable: host("button") }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("@/ui/Text", () => ({ Text: host("span") }));
vi.mock("@/ui/Page", () => ({
  Field: (p: FieldProps) => {
    type.into = p.onChangeText;
    return createElement("output", { "data-testid": p.testID }, p.value);
  },
}));
vi.mock("@/ui/Button", () => ({
  Button: (p: ButtonProps) =>
    createElement(
      "button",
      { "data-testid": p.testID, disabled: p.disabled, onClick: p.onPress },
      p.label,
    ),
}));
vi.mock("@/ui/theme", () => ({ colors: {}, selectionControl: {}, space: {} }));

const { OwnBirthDateForm } = await import("../customer/OwnBirthDateForm");

const TOO_YOUNG = "bookFlow.errors.ONLINE_AGE_MINIMUM";
const save = vi.fn<(dateOfBirth: string) => Promise<void>>();
let root: Root;
let page: HTMLElement;

const enter = (text: string) => flushSync(() => type.into(text));
async function confirm() {
  flushSync(() => page.querySelector<HTMLElement>("[data-testid=own-birth-date-save]")!.click());
  await vi.waitFor(() => undefined);
  await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
  save.mockReset();
  save.mockResolvedValue(undefined);
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
  flushSync(() => root.render(createElement(OwnBirthDateForm, { onSave: save })));
});
afterEach(() => {
  flushSync(() => root.unmount());
  page.remove();
});

it("saves only when confirmed, not the 3 on the way to 35", async () => {
  enter("3");
  enter("35");
  expect(save).not.toHaveBeenCalled();
  await confirm();
  expect(save.mock.calls).toEqual([[memberAgeToDate({ years: 35, months: 0 })]]);
  expect(page.textContent).not.toContain(TOO_YOUNG);
});

it("tells someone under 18 to ask a parent, and saves nothing", async () => {
  enter("17");
  expect(page.textContent).not.toContain(TOO_YOUNG);
  await confirm();
  expect(save).not.toHaveBeenCalled();
  expect(page.textContent).toContain(TOO_YOUNG);
  // A typing mistake can be corrected.
  enter("18");
  expect(page.textContent).not.toContain(TOO_YOUNG);
  await confirm();
  expect(save).toHaveBeenCalledTimes(1);
});

it("clears the error after a save that works, and saves once for a double tap", async () => {
  save.mockRejectedValueOnce({ message: "network down" });
  enter("35");
  await confirm();
  expect(page.textContent).toContain("common.somethingWentWrong");
  save.mockClear();
  let finish = () => undefined as void;
  save.mockImplementationOnce(() => new Promise((resolve) => (finish = () => resolve())));
  const button = page.querySelector<HTMLElement>("[data-testid=own-birth-date-save]")!;
  flushSync(() => button.click());
  expect(page.textContent).not.toContain("common.somethingWentWrong");
  flushSync(() => button.click());
  finish();
  await new Promise((resolve) => setTimeout(resolve, 0));
  expect(save.mock.calls).toEqual([[memberAgeToDate({ years: 35, months: 0 })]]);
  expect(page.textContent).not.toContain("common.somethingWentWrong");
  expect(page.textContent).not.toContain(TOO_YOUNG);
});

it("names what the button does: the age can't be changed later", () => {
  expect(page.textContent).toContain("bookFlow.saveOwnAge");
});

it("explains the server's answer, and never shows a raw error", async () => {
  save.mockRejectedValueOnce({ message: "ACCOUNT_AGE_MINIMUM: Famy accounts are for…" });
  enter("30");
  await confirm();
  expect(page.textContent).toContain(TOO_YOUNG);
  save.mockRejectedValueOnce({ message: "network down" });
  await confirm();
  expect(page.textContent).toContain("common.somethingWentWrong");
  expect(page.textContent).not.toContain("network down");
});
