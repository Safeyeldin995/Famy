import { afterEach, expect, it, vi } from "vitest";
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import i18n from "@/lib/i18n";
import { timeChoiceLabel } from "@/lib/provider/scheduleDate";
import type { WorkingRule } from "@/lib/provider/setupHelpers";
import { WeeklyHoursEditor } from "../WeeklyHoursEditor";

afterEach(() => cleanup());

vi.mock("@/components/famio/BottomSheetSelect", () => ({
  BottomSheetSelect: ({
    label,
    value,
    onChange,
    options,
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
    options: { value: string; label: string }[];
  }) => (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  ),
}));

const multiPeriodMonday = [
  { weekday: 1, start_time: "00:00", end_time: "06:00" },
  { weekday: 1, start_time: "09:00", end_time: "17:00" },
  { weekday: 3, start_time: "09:00", end_time: "17:00" },
];

function multiPeriodConfirmText() {
  return i18n.t("scheduleUi.sameHoursConfirmMulti", {
    start: timeChoiceLabel("00:00", i18n.language),
    end: timeChoiceLabel("06:00", i18n.language),
  });
}

function WeeklyHoursEditorHarness({ initial }: { initial: WorkingRule[] }) {
  const [value, setValue] = useState(initial);
  const [sameHours, setSameHours] = useState(false);
  return (
    <WeeklyHoursEditor
      value={value}
      onChange={setValue}
      sameHours={sameHours}
      onSameHoursChange={setSameHours}
    />
  );
}

it("asks before same-hours when days differ and keeps rows on No", () => {
  const onChange = vi.fn();
  const onSameHoursChange = vi.fn();
  render(
    <WeeklyHoursEditor
      value={multiPeriodMonday}
      onChange={onChange}
      sameHours={false}
      onSameHoursChange={onSameHoursChange}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(screen.getByText(multiPeriodConfirmText())).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  expect(onSameHoursChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.no") }));
  expect(onChange).not.toHaveBeenCalled();
  expect(onSameHoursChange).not.toHaveBeenCalled();
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
});

it("closes the dialog on Escape without changing hours or ticking the box", () => {
  const onChange = vi.fn();
  const onSameHoursChange = vi.fn();
  render(
    <WeeklyHoursEditor
      value={multiPeriodMonday}
      onChange={onChange}
      sameHours={false}
      onSameHoursChange={onSameHoursChange}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  const dialog = screen.getByRole("alertdialog");
  fireEvent.keyDown(dialog, { key: "Escape", code: "Escape" });
  expect(screen.queryByRole("alertdialog")).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
  expect(onSameHoursChange).not.toHaveBeenCalled();
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
});

it("collapses to one period per day when same-hours is confirmed", () => {
  const onChange = vi.fn();
  const onSameHoursChange = vi.fn();
  render(
    <WeeklyHoursEditor
      value={multiPeriodMonday}
      onChange={onChange}
      sameHours={false}
      onSameHoursChange={onSameHoursChange}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  expect(onSameHoursChange).toHaveBeenCalledWith(true);
  expect(onChange).toHaveBeenCalledWith([
    { weekday: 1, start_time: "00:00", end_time: "06:00" },
    { weekday: 3, start_time: "00:00", end_time: "06:00" },
  ]);
});

it("restores every original row after confirm then untick", () => {
  render(<WeeklyHoursEditorHarness initial={multiPeriodMonday} />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(true);
  expect(screen.getAllByLabelText(i18n.t("pro.schedule.start"))).toHaveLength(1);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect((screen.getByRole("checkbox") as HTMLInputElement).checked).toBe(false);
  expect(screen.getAllByLabelText(i18n.t("pro.schedule.start"))).toHaveLength(3);
  expect(
    screen
      .getAllByLabelText(i18n.t("pro.schedule.start"))
      .map((node) => (node as HTMLSelectElement).value),
  ).toEqual(["00:00", "09:00", "09:00"]);
});

it("keeps only remaining days when same-hours is unticked after removing a day", () => {
  const different = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "12:00", end_time: "18:00" },
  ];
  render(<WeeklyHoursEditorHarness initial={different} />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.days.wed") }));
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(
    screen
      .getAllByLabelText(i18n.t("pro.schedule.start"))
      .map((node) => (node as HTMLSelectElement).value),
  ).toEqual(["09:00"]);
});

it("restores saved hours and keeps a new day when same-hours is unticked after adding Friday", () => {
  const different = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "12:00", end_time: "18:00" },
  ];
  render(<WeeklyHoursEditorHarness initial={different} />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.days.fri") }));
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(
    screen
      .getAllByLabelText(i18n.t("pro.schedule.start"))
      .map((node) => (node as HTMLSelectElement).value),
  ).toEqual(["09:00", "12:00", "09:00"]);
});

it("leaves no days enabled when same-hours is unticked after removing every day", () => {
  const different = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "12:00", end_time: "18:00" },
  ];
  render(<WeeklyHoursEditorHarness initial={different} />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.days.sun") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("pro.schedule.days.wed") }));
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(screen.queryAllByLabelText(i18n.t("pro.schedule.start"))).toHaveLength(0);
});

it("keeps edited shared hours on every day when same-hours is unticked after a change", () => {
  const shared = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "09:00", end_time: "17:00" },
  ];
  render(<WeeklyHoursEditorHarness initial={shared} />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.change(screen.getByLabelText(i18n.t("pro.schedule.start")), {
    target: { value: "10:00" },
  });
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(
    screen
      .getAllByLabelText(i18n.t("pro.schedule.start"))
      .every((node) => (node as HTMLSelectElement).value === "10:00"),
  ).toBe(true);
});

it("restores per-day hours when same-hours is unticked without any edit", () => {
  const different = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "12:00", end_time: "18:00" },
  ];
  render(<WeeklyHoursEditorHarness initial={different} />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(
    screen
      .getAllByLabelText(i18n.t("pro.schedule.start"))
      .map((node) => (node as HTMLSelectElement).value),
  ).toEqual(["09:00", "12:00"]);
});

it("forgets the pre-shared snapshot after hours are saved", () => {
  const different = [
    { weekday: 0, start_time: "09:00", end_time: "17:00" },
    { weekday: 3, start_time: "12:00", end_time: "18:00" },
  ];
  function SavedHarness() {
    const [value, setValue] = useState(different);
    const [sameHours, setSameHours] = useState(false);
    const [savedAt, setSavedAt] = useState(0);
    return (
      <>
        <WeeklyHoursEditor
          value={value}
          onChange={setValue}
          sameHours={sameHours}
          onSameHoursChange={setSameHours}
          hoursSavedAt={savedAt}
        />
        <button type="button" onClick={() => setSavedAt((n) => n + 1)}>
          save
        </button>
      </>
    );
  }
  render(<SavedHarness />);
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.yes") }));
  fireEvent.click(screen.getByText("save"));
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(
    screen
      .getAllByLabelText(i18n.t("pro.schedule.start"))
      .every((node) => (node as HTMLSelectElement).value === "09:00"),
  ).toBe(true);
});

it("does not ask when every enabled day already shares one interval", () => {
  const onChange = vi.fn();
  const onSameHoursChange = vi.fn();
  const shared = [
    { weekday: 0, start_time: "18:00", end_time: "24:00" },
    { weekday: 3, start_time: "18:00", end_time: "24:00" },
  ];
  render(
    <WeeklyHoursEditor
      value={shared}
      onChange={onChange}
      sameHours={false}
      onSameHoursChange={onSameHoursChange}
    />,
  );
  fireEvent.click(screen.getByRole("checkbox", { name: i18n.t("providerSetup.sameHours") }));
  expect(screen.queryByRole("button", { name: i18n.t("scheduleUi.yes") })).toBeNull();
  expect(onSameHoursChange).toHaveBeenCalledWith(true);
});
