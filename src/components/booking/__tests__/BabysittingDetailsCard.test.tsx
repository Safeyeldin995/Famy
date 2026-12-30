import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import ar from "@/lib/i18n/locales/ar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, opts?: Record<string, unknown>) => {
      const parts = key.split(".");
      let node: unknown = ar;
      for (const p of parts) node = (node as Record<string, unknown>)?.[p];
      return typeof node === "string"
        ? node.replace(/\{\{(\w+)\}\}/g, (_, k) => String(opts?.[k] ?? ""))
        : key;
    },
    i18n: { language: "ar" },
  }),
}));

import { BabysittingDetailsCard } from "../BabysittingDetailsCard";

afterEach(cleanup);

describe("BabysittingDetailsCard", () => {
  it("shows tasks, who is home, and pets before the sitter accepts", () => {
    render(
      <BabysittingDetailsCard
        status="pending"
        childCount={1}
        children={[]}
        details={{
          tasks: ["play"],
          home_presence: "family_present",
          pets: ["none"],
          children: [{ position: 1, age_group: "infant", special_needs: false }],
        }}
      />,
    );
    expect(screen.getByTestId("pro-babysitting-details")).toBeTruthy();
    expect(screen.getByText(ar.babysittingBooking.tasks.play)).toBeTruthy();
    expect(screen.getByText(ar.babysittingBooking.home.family_present)).toBeTruthy();
    expect(screen.getByText(ar.babysittingBooking.pets.none)).toBeTruthy();
    expect(screen.getByText(/تظهر الأسماء والملاحظات الصحية بعد قبول الحجز/)).toBeTruthy();
  });
});