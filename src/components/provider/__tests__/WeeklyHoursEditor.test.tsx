import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import i18n from "@/lib/i18n";
import { timeChoiceLabel } from "@/lib/provider/scheduleDate";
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
  const confirmText = `${i18n.t("scheduleUi.sameHoursConfirm", {
    start: timeChoiceLabel("00:00", i18n.language),
    end: timeChoiceLabel("06:00", i18n.language),
  })} ${i18n.t("scheduleUi.sameHoursRemoveExtraPeriods")}`;
  expect(screen.getByText(confirmText)).toBeTruthy();
  expect(onChange).not.toHaveBeenCalled();
  expect(onSameHoursChange).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: i18n.t("scheduleUi.no") }));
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
