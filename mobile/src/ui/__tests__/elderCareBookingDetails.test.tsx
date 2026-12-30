// @vitest-environment jsdom
/** The app's elder care form follows the same nurse-only rules as the website. */
import { createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  EMPTY_ELDER_CARE_ANSWERS,
  type ElderCareAnswers,
  type ElderCareProviderType,
} from "@shared/booking/elderCareDetails";

type HostProps = {
  children?: ReactNode;
  testID?: string;
  accessibilityLabel?: string;
  accessibilityState?: { checked?: boolean; disabled?: boolean };
  disabled?: boolean;
  onPress?: () => void;
};
const host = (tag: string) => (p: HostProps) =>
  createElement(
    tag,
    {
      "data-testid": p.testID,
      "aria-label": p.accessibilityLabel,
      "aria-checked": p.accessibilityState?.checked,
      disabled: p.disabled || undefined,
      onClick: p.onPress,
    },
    p.children,
  );
vi.mock("react-native", () => ({ View: host("div"), Pressable: host("button") }));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (k: string) => k }) }));
vi.mock("lucide-react-native", () => ({ Check: () => null }));
vi.mock("../Text", () => ({ Text: host("span") }));
vi.mock("../Page", () => ({ Field: () => null, ui: {} }));
vi.mock("../customer/ElderCareTypeLabel", () => ({ CompanionCareNotice: () => null }));
vi.mock("../theme", () => ({ colors: {}, radius: {}, selectionControl: {}, space: {} }));

const VISIT = "elderly-companionship";
const DAILY = "elderly-daily-assistance";
let root: Root;
let el: HTMLElement;
let answers: ElderCareAnswers;
let slug: string;
let type: ElderCareProviderType | null;

beforeEach(() => {
  el = document.body.appendChild(document.createElement("div"));
  root = createRoot(el);
  answers = { ...EMPTY_ELDER_CARE_ANSWERS };
});
afterEach(() => {
  root.unmount();
  el.remove();
});

async function draw() {
  const { ElderCareBookingDetails } = await import("../customer/ElderCareBookingDetails");
  flushSync(() =>
    root.render(
      createElement(ElderCareBookingDetails, {
        serviceSlug: slug,
        providerCareType: type,
        answers,
        onAnswers: (next: ElderCareAnswers) => {
          answers = next;
        },
      }),
    ),
  );
}
const button = (label: string) =>
  el.querySelector<HTMLButtonElement>(`button[aria-label="elderCareBooking.${label}"]`);
async function press(label: string) {
  button(label)!.click();
  await draw();
}

it("a companion never sees injections or wound dressing; daily care has bp, sugar and tablets", async () => {
  type = "companion";
  slug = DAILY;
  await draw();
  for (const name of ["bp", "sugar", "medications", "medication_reminders"])
    expect(button(`tasks.${name}`), name).toBeTruthy();
  for (slug of [DAILY, VISIT]) {
    await draw();
    expect(button("tasks.injections")).toBeNull();
    expect(button("tasks.wound_dressing")).toBeNull();
  }
});

it("choosing injections answers yes, and no cannot be chosen until it is removed", async () => {
  type = "nurse";
  slug = VISIT;
  answers.needsNursing = false;
  await draw();
  await press("tasks.injections");
  expect(answers).toMatchObject({ needsNursing: true, tasks: ["injections"] });
  expect(button("needsNursingNo")!.disabled).toBe(true);
  expect(el.querySelector('[data-testid="elder-care-nursing-locked"]')).toBeTruthy();
  await press("tasks.injections");
  expect(button("needsNursingNo")!.disabled).toBe(false);
  await press("needsNursingNo");
  expect(answers.needsNursing).toBe(false);
});

it("does not ask for caregiver gender at booking", async () => {
  type = "nurse";
  slug = VISIT;
  await draw();
  expect(button("caregiverGender.any")).toBeNull();
});

it("until the provider type is known, the nursing tasks stay hidden", async () => {
  type = null;
  slug = VISIT;
  await draw();
  expect(button("tasks.bp")).toBeTruthy();
  expect(button("tasks.injections")).toBeNull();
});
