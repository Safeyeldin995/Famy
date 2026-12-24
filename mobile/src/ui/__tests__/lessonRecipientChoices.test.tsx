// @vitest-environment jsdom
/** Who an online lesson is for: every child is listed, and a child picked before stays picked. */
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement, useState, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { memberAgeToDate } from "@shared/familyMemberAge";
import {
  onlineBookingLearnerAgeIssue,
  onlineBookingSupervisionMode,
  onlineLearnerReady,
} from "@shared/online/onlineBookingLearnerAge";

type Option = { value: string; label: string };
type ChoicesProps = { value: string; onChange: (value: string) => void; options: Option[] };

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (k: string) => k, i18n: { language: "ar" } }),
}));
vi.mock("@/ui/Page", () => ({
  Choices: (p: ChoicesProps) =>
    createElement(
      "div",
      null,
      p.options.map((o) =>
        createElement(
          "button",
          {
            key: o.value,
            role: "radio",
            "aria-checked": p.value === o.value,
            "data-id": o.value,
            onClick: () => p.onChange(o.value),
          },
          o.label,
        ),
      ) as ReactNode,
    ),
}));

const { LessonRecipientChoices } = await import("../customer/LessonRecipientChoices");
const { useOnlineRecipientCheck } = await import("../customer/useOnlineRecipientCheck");

const born = (years: number) => memberAgeToDate({ years, months: 0 });
const YOUNG = { id: "young", full_name: "ليلى", date_of_birth: born(7) };
const TEEN = { id: "teen", full_name: "عمر", date_of_birth: born(14) };
type Members = { data?: (typeof YOUNG)[]; isSuccess: boolean; isFetching: boolean };
const loaded = (...data: (typeof YOUNG)[]): Members => ({
  data,
  isSuccess: true,
  isFetching: false,
});
const LOADING: Members = { isSuccess: false, isFetching: true };

let root: Root;
let page: HTMLElement;
let recipient = "";
let choose: (id: string) => void = () => undefined;

function Form({ start, members, online }: { start: string; members: Members; online: boolean }) {
  const [value, setValue] = useState(start);
  recipient = value;
  choose = setValue;
  useOnlineRecipientCheck(online, members, setValue);
  return createElement(LessonRecipientChoices, {
    value,
    onChange: setValue,
    members: members.data ?? [],
  });
}

async function show(start: string, members: Members, online = true) {
  flushSync(() => root.render(createElement(Form, { start, members, online })));
  await new Promise((resolve) => setTimeout(resolve, 0));
}
const listed = () =>
  [...page.querySelectorAll<HTMLElement>("[role=radio]")].map((b) => b.dataset.id);
const checked = () => page.querySelector<HTMLElement>("[aria-checked=true]")?.dataset.id;

beforeEach(() => {
  page = document.createElement("div");
  document.body.append(page);
  root = createRoot(page);
});
afterEach(() => {
  flushSync(() => root.unmount());
  page.remove();
});

it("lists a child under 12, who can be chosen once the parent confirms", async () => {
  await show("myself", loaded(YOUNG, TEEN));
  expect(listed()).toEqual(["myself", "young", "teen"]);
  flushSync(() => page.querySelector<HTMLElement>("[data-id=young]")!.click());
  expect(checked()).toBe("young");
  const issue = onlineBookingLearnerAgeIssue(recipient, null, [YOUNG, TEEN]);
  expect(issue).toBe("parent_supervision_required");
  expect(onlineLearnerReady(issue, false)).toBe(false);
  expect(onlineLearnerReady(issue, true)).toBe(true);
  expect(onlineBookingSupervisionMode(issue, true)).toBe("parent_online");
});

it("keeps a child chosen in search or in the booking being repeated, at every age", async () => {
  for (const child of [YOUNG, TEEN]) {
    flushSync(() => root.unmount());
    root = createRoot(page);
    await show(child.id, LOADING);
    expect(recipient).toBe(child.id);
    await show(child.id, loaded(YOUNG, TEEN));
    expect(checked()).toBe(child.id);
  }
});

it("starts on the account holder when nobody was chosen, or the person was removed", async () => {
  await show("myself", loaded(YOUNG));
  expect(checked()).toBe("myself");
  flushSync(() => root.unmount());
  root = createRoot(page);
  await show("removed", loaded(YOUNG));
  expect(checked()).toBe("myself");
});

it("waits for a fresh list, and never resets a child added on this page", async () => {
  // The saved list is older than the child; the fresh one has them.
  await show("young", { data: [TEEN], isSuccess: true, isFetching: true });
  expect(recipient).toBe("young");
  await show("young", loaded(TEEN, YOUNG));
  expect(checked()).toBe("young");
  flushSync(() => choose("just-added"));
  await show("young", loaded(TEEN, YOUNG));
  expect(recipient).toBe("just-added");
});

it("is what the booking page uses, with the whole family list", () => {
  const screen = readFileSync(
    path.join(import.meta.dirname, "../../app/(customer)/book/[providerId].tsx"),
    "utf8",
  );
  expect(screen).toMatch(/useOnlineRecipientCheck\(isOnlineBooking, members, setRecipient\);/);
  const [picker] = /<LessonRecipientChoices[\s\S]*?\/>/.exec(screen) ?? [];
  expect(picker).toContain("members={members.data ?? []}");
  expect(screen).not.toMatch(
    /useEffect\(\(\) => \{[^}]*isOnlineBooking[^}]*setRecipient\("myself"\)/,
  );
  // The missing confirmation is said, both above the button and at the list.
  const [reason] = /bookingDisabledReason\(\{[\s\S]*?\}\)/.exec(screen) ?? [];
  expect(reason).toMatch(/^\s*parentConfirmationMissing,$/m);
  const [hint] = /const fieldHintContext = useMemo\(\s*\(\) => \(\{[\s\S]*?\}\)/.exec(screen) ?? [];
  expect(hint).toMatch(/^\s*parentConfirmationMissing,$/m);
});

it("leaves a visit at home alone", async () => {
  await show("removed", loaded(YOUNG), false);
  expect(recipient).toBe("removed");
});
