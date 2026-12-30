import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { ElderCareBookingDetails } from "../ElderCareBookingDetails";
import {
  EMPTY_ELDER_CARE_ANSWERS,
  type ElderCareAnswers,
  type ElderCareProviderType,
} from "@/lib/booking/elderCareDetails";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

const VISIT = "elderly-companionship";
const DAILY = "elderly-daily-assistance";
const task = (name: string) => screen.queryByText(`elderCareBooking.tasks.${name}`);
const yes = () => screen.getByText("elderCareBooking.needsNursingYes").closest("button")!;
const no = () => screen.getByText("elderCareBooking.needsNursingNo").closest("button")!;
const pressed = (el: HTMLElement) => el.getAttribute("aria-pressed");

let latest: ElderCareAnswers;
function Form({
  slug,
  type,
  start = {},
}: {
  slug: string;
  type: ElderCareProviderType | null;
  start?: Partial<ElderCareAnswers>;
}) {
  const [answers, setAnswers] = useState({ ...EMPTY_ELDER_CARE_ANSWERS, ...start });
  latest = answers;
  return (
    <ElderCareBookingDetails
      serviceSlug={slug}
      providerCareType={type}
      answers={answers}
      onAnswers={setAnswers}
    />
  );
}

it("a companion never sees injections or wound dressing; daily care has bp, sugar and tablets", () => {
  const { rerender } = render(<Form slug={DAILY} type="companion" />);
  for (const name of ["bp", "sugar", "medications", "medication_reminders"])
    expect(task(name)).toBeTruthy();
  for (const slug of [DAILY, VISIT]) {
    rerender(<Form slug={slug} type="companion" />);
    expect(task("injections")).toBeNull();
    expect(task("wound_dressing")).toBeNull();
  }
});

it("until the provider type is known, the nursing tasks stay hidden", () => {
  render(<Form slug={VISIT} type={null} />);
  expect(task("bp")).toBeTruthy();
  expect(task("injections")).toBeNull();
});

it("choosing injections answers yes, and no cannot be chosen until it is removed", () => {
  render(<Form slug={VISIT} type="nurse" start={{ needsNursing: false }} />);
  expect(pressed(no())).toBe("true");
  fireEvent.click(task("injections")!);
  expect(latest).toMatchObject({ needsNursing: true, tasks: ["injections"] });
  expect(pressed(yes())).toBe("true");
  expect(no().disabled).toBe(true);
  expect(screen.getByTestId("elder-care-nursing-locked")).toBeTruthy();
  fireEvent.click(no());
  expect(latest.needsNursing).toBe(true);

  fireEvent.click(task("injections")!);
  expect(no().disabled).toBe(false);
  expect(screen.queryByTestId("elder-care-nursing-locked")).toBeNull();
  fireEvent.click(no());
  expect(latest.needsNursing).toBe(false);
});

it("does not ask for caregiver gender at booking", () => {
  render(<Form slug={VISIT} type="nurse" />);
  expect(screen.queryByText("elderCareBooking.caregiverGenderTitle")).toBeNull();
});

it("hides the task picker when the service has only one task", () => {
  render(<Form slug="elderly-overnight-assistance" type="nurse" />);
  expect(screen.queryByText("elderCareBooking.tasksTitle")).toBeNull();
});

it("a nursing task left in state does not survive a change of provider or service", () => {
  const { rerender } = render(
    <Form slug={VISIT} type="nurse" start={{ tasks: ["injections", "bp"] }} />,
  );
  rerender(<Form slug={DAILY} type="companion" />);
  fireEvent.click(task("meals")!);
  expect(latest.tasks).toEqual(["bp", "meals"]);
});
