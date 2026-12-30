import { beforeAll, describe, expect, it, vi } from "vitest";
import { createInstance, type i18n as I18n } from "i18next";

let i18n: I18n;

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (...args: Parameters<I18n["t"]>) => i18n.t(...args),
    i18n,
  }),
}));

vi.mock("lucide-react", () => ({
  HeartHandshake: () => null,
}));

import { render } from "@testing-library/react";
import {
  buildElderCareSnapshotDisplayRows,
  elderCareSnapshotRenderedText,
} from "../elderCareSnapshotDisplay";
import { ElderCareDetailsCard } from "@/components/booking/ElderCareDetailsCard";
import { AdminElderCareDetails } from "@/components/admin/AdminElderCareDetails";
import type { BookingElderEmbed } from "../elderBookingEmbed";

const FULL_ELDER: BookingElderEmbed = {
  full_name: "والد التجربة",
  relationship: "father",
  date_of_birth: "1948-06-01",
  elder_mobility: "wheelchair",
  elder_conditions: ["سكري", "ضغط"],
  medications: "ميتفورمين",
  allergies: "البنسلين",
  medical_notes: "يحتاج مساعدة يومية",
  doctor_name: "د. أحمد",
  doctor_phone: "+201012345678",
  emergency_contact_name: "محمد",
  emergency_contact_phone: "+201098765432",
};

const FULL_DETAILS = {
  tasks: ["bp", "medications"],
  home_presence: "family_present",
  address_access: { landmark: "برج القاهرة", floor: "3", has_elevator: false },
};

function assertNoRawTranslationKeys(text: string) {
  expect(text).not.toMatch(/familyMembers\./);
  expect(text).not.toMatch(/elderCareBooking\.tasks\./);
  expect(text).not.toMatch(/elderCareBooking\.caregiverGender\./);
  expect(text).not.toMatch(/babysittingBooking\.home\./);
}

beforeAll(async () => {
  i18n = createInstance();
  const ar = (await import("@/lib/i18n/locales/ar")).default;
  const en = (await import("@/lib/i18n/locales/en")).default;
  await i18n.init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
});

describe("buildElderCareSnapshotDisplayRows", () => {
  it("omits caregiver gender from snapshots when the preference is any", async () => {
    await i18n.changeLanguage("ar");
    const rows = buildElderCareSnapshotDisplayRows(
      {
        details: FULL_DETAILS,
        caregiverGenderPreference: "any",
        elder: FULL_ELDER,
        status: "confirmed",
        bookingNotes: null,
        showPendingPlaceholder: true,
      },
      { t: i18n.t.bind(i18n), language: "ar", formatPhone: (p) => p },
    );
    expect(rows.some((r) => r.key === "caregiverGender")).toBe(false);
  });
  const baseInput = {
    details: FULL_DETAILS,
    caregiverGenderPreference: "female",
    elder: FULL_ELDER,
    status: "confirmed",
    bookingNotes: "كود البوابة 4455",
    showPendingPlaceholder: true,
  };

  for (const lng of ["ar", "en"] as const) {
    it(`includes every snapshot field in ${lng}`, async () => {
      await i18n.changeLanguage(lng);
      const rows = buildElderCareSnapshotDisplayRows(baseInput, {
        t: i18n.t.bind(i18n),
        language: lng,
        formatPhone: (p) => p,
      });
      const keys = rows.map((r) => r.key);
      expect(keys).toEqual(
        expect.arrayContaining([
          "nameAge",
          "mobility",
          "conditions",
          "medications",
          "allergies",
          "medicalNotes",
          "doctor",
          "emergency",
          "caregiverGender",
          "tasks",
          "homePresence",
          "access-elderCareBooking.landmark",
          "access-elderCareBooking.floor",
          "access-elderCareBooking.elevatorLabel",
          "bookingNotes",
        ]),
      );
      const text = elderCareSnapshotRenderedText(rows);
      assertNoRawTranslationKeys(text);
      expect(text).toContain(FULL_ELDER.full_name!);
      expect(text).toContain(FULL_ELDER.medications!);
      expect(text).toContain("كود البوابة 4455");
    });
  }
});

describe("elder care snapshot cards", () => {
  const props = {
    details: FULL_DETAILS,
    caregiverGenderPreference: "female" as const,
    elder: FULL_ELDER,
    status: "confirmed",
    bookingNotes: "Gate code 4455",
  };

  for (const lng of ["ar", "en"] as const) {
    it(`web provider card renders all fields in ${lng} without raw keys`, async () => {
      await i18n.changeLanguage(lng);
      const { container } = render(<ElderCareDetailsCard {...props} />);
      assertNoRawTranslationKeys(container.textContent ?? "");
      expect(container.textContent).toMatch(/والد التجربة/);
    });

    it(`admin card renders mobility label in ${lng} without raw keys`, async () => {
      await i18n.changeLanguage(lng);
      const { container } = render(<AdminElderCareDetails {...props} />);
      assertNoRawTranslationKeys(container.textContent ?? "");
      const mobilityLabel = i18n.t("familyMembers.elderMobilityLevels.wheelchair");
      expect(container.textContent).toContain(mobilityLabel);
    });

    it(`mobile provider surface matches shared rows in ${lng}`, async () => {
      await i18n.changeLanguage(lng);
      const rows = buildElderCareSnapshotDisplayRows(
        { ...props, showPendingPlaceholder: true },
        { t: i18n.t.bind(i18n), language: lng, formatPhone: (p) => p },
      );
      const text = elderCareSnapshotRenderedText(rows);
      assertNoRawTranslationKeys(text);
      expect(rows.some((r) => r.key === "doctor")).toBe(true);
    });

    it(`customer web summary card in ${lng} without raw keys`, async () => {
      await i18n.changeLanguage(lng);
      const { container } = render(<ElderCareDetailsCard {...props} />);
      assertNoRawTranslationKeys(container.textContent ?? "");
      expect(container.textContent).toContain(props.bookingNotes);
    });
  }
});
