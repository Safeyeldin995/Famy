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
  it("lists every pending child without names under «لمن الحجز»", () => {
    render(
      <BabysittingDetailsCard
        status="pending"
        childCount={2}
        children={[]}
        details={{
          tasks: ["play"],
          home_presence: "family_present",
          pets: ["none"],
          children: [
            { position: 1, age_group: "infant", special_needs: false },
            { position: 2, age_group: "preschool", special_needs: true },
          ],
        }}
      />,
    );
    expect(screen.getByText(ar.babysittingBooking.recipientTitle)).toBeTruthy();
    expect(screen.getByText(/طفل 1/)).toBeTruthy();
    expect(screen.getByText(/طفل 2/)).toBeTruthy();
    expect(screen.queryByText(/Sara/)).toBeNull();
    expect(screen.getByText(ar.babysittingBooking.specialYes)).toBeTruthy();
  });

  it("shows both children's names after acceptance", () => {
    render(
      <BabysittingDetailsCard
        status="confirmed"
        childCount={2}
        children={[
          {
            position: 1,
            full_name: "آدم",
            date_of_birth: "2020-01-01",
            gender: "male",
            allergies: null,
            medical_notes: null,
            special_needs: false,
            special_needs_note: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
          },
          {
            position: 2,
            full_name: "سارة",
            date_of_birth: "2018-06-01",
            gender: "female",
            allergies: null,
            medical_notes: null,
            special_needs: false,
            special_needs_note: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
          },
        ]}
        details={null}
      />,
    );
    expect(screen.getByText(/آدم/)).toBeTruthy();
    expect(screen.getByText(/سارة/)).toBeTruthy();
    expect(screen.queryByText(ar.babysittingBooking.namesAfterConfirm)).toBeNull();
  });

  it("uses the child's gender for special-needs copy after acceptance", () => {
    render(
      <BabysittingDetailsCard
        status="confirmed"
        childCount={1}
        children={[
          {
            position: 1,
            full_name: "نور",
            date_of_birth: "2018-06-01",
            gender: "female",
            allergies: null,
            medical_notes: null,
            special_needs: true,
            special_needs_note: null,
            emergency_contact_name: null,
            emergency_contact_phone: null,
          },
        ]}
        details={null}
      />,
    );
    expect(screen.getByText(ar.babysittingBooking.specialYesFemale)).toBeTruthy();
    expect(screen.queryByText(ar.babysittingBooking.specialYesMale)).toBeNull();
  });

  it("shows tasks, who is home, and pets before the sitter accepts", () => {
    render(
      <BabysittingDetailsCard
        status="pending"
        childCount={1}
        children={[]}
        supervisionMode="adult_present"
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

  it("shows the cameras line from stored supervision when alone", () => {
    render(
      <BabysittingDetailsCard
        status="pending"
        childCount={1}
        children={[]}
        supervisionMode="cameras"
        details={{
          tasks: ["play"],
          home_presence: "alone",
          pets: ["none"],
          children: [{ position: 1, age_group: "infant", special_needs: false }],
        }}
      />,
    );
    expect(screen.getByText(ar.babysittingBooking.supervisionCamerasLine)).toBeTruthy();
  });

  it("shows supervision for legacy bookings without babysitting_details", () => {
    render(
      <BabysittingDetailsCard
        status="confirmed"
        childCount={1}
        children={[]}
        supervisionMode="cameras"
        details={null}
      />,
    );
    expect(screen.getByTestId("pro-babysitting-details")).toBeTruthy();
    expect(screen.getByText(ar.babysittingBooking.supervisionCamerasLine)).toBeTruthy();
  });

  it("shows both home and supervision when they contradict", () => {
    render(
      <BabysittingDetailsCard
        status="confirmed"
        childCount={1}
        children={[]}
        supervisionMode="adult_present"
        details={{ home_presence: "alone", pets: ["none"], tasks: [], children: [] }}
      />,
    );
    expect(screen.getByText(ar.babysittingBooking.home.alone)).toBeTruthy();
    expect(screen.getByText(ar.bookFlow.supervision.adult_present.title)).toBeTruthy();
  });
});
