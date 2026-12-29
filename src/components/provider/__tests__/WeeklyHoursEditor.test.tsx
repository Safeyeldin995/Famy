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
  }: {
    label: string;
    value: string;
    onChange: (value: string) => void;
  }) => (
    <label>
      {label}
      <select aria-label={label} value={value} onChange={(event) => onChange(event.target.value)}>
        <option value={value}>{value}</option>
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
