import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("@/lib/db/cancellation-queries", () => ({
  useCancellationReasons: () => ({
    isLoading: false,
    data: [
      {
        id: "r1",
        name_ar: "تغيير في الخطط",
        name_en: "Change of plans",
        requires_note: false,
        applicable_statuses: ["pending", "confirmed"],
      },
    ],
  }),
}));

import { CancelBookingDialog } from "../ui";

afterEach(cleanup);

function setup() {
  const onConfirm = vi.fn();
  render(
    <div dir="rtl">
      <CancelBookingDialog
        open
        actorType="customer"
        bookingStatus="pending"
        title="إلغاء الحجز؟"
        reasonLabel="السبب"
        notePlaceholder=""
        confirmLabel="تأكيد"
        cancelLabel="رجوع"
        onCancel={() => {}}
        onConfirm={onConfirm}
      />
    </div>,
  );
  return onConfirm;
}

it("clicking «تأكيد» after choosing a reason calls the cancel action", () => {
  const onConfirm = setup();
  fireEvent.change(screen.getByRole("combobox"), { target: { value: "r1" } });
  fireEvent.click(screen.getByRole("button", { name: "تأكيد" }));
  expect(onConfirm).toHaveBeenCalledWith("r1", "");
});

it("clicking «تأكيد» without a reason explains why instead of doing nothing", () => {
  const onConfirm = setup();
  const confirm = screen.getByRole("button", { name: "تأكيد" });
  expect((confirm as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(confirm);
  expect(onConfirm).not.toHaveBeenCalled();
  expect(screen.getByRole("alert").textContent).toBe("pro.booking.chooseReason");
});
