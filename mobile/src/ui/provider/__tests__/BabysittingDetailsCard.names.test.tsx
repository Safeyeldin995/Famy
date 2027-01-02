// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import ar from "@shared/i18n/locales/ar";

function box({ children }: { children?: unknown }) {
  return createElement("div", null, children);
}
function text({ children }: { children?: unknown }) {
  return createElement("span", null, children);
}

vi.mock("react-native", () => ({ View: box, StyleSheet: { create: <T,>(s: T) => s } }));
vi.mock("lucide-react-native", () => ({ Baby: () => null }));
vi.mock("@/ui/Text", () => ({ Text: text }));
vi.mock("@/ui/theme", () => ({
  colors: { brand: "#f00", border: "#ccc" },
  space: { xs: 4, sm: 8 },
}));
vi.mock("../cards", () => ({ proCard: { row: {} } }));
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

let root: Root;
let host: HTMLDivElement;

const twoPending = {
  status: "pending",
  childCount: 2,
  children: [] as [],
  details: {
    tasks: ["play"],
    home_presence: "family_present",
    pets: ["none"],
    children: [
      { position: 1, age_group: "preschool", special_needs: false },
      { position: 2, age_group: "school_age", special_needs: false },
    ],
  },
};

const twoConfirmed = {
  status: "confirmed",
  childCount: 2,
  children: [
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
  ],
  details: null,
};

describe("BabysittingDetailsCard child names (#1108)", () => {
  beforeEach(() => {
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });
  afterEach(() => {
    root.unmount();
    host.remove();
  });

  it("lists both children without names before acceptance", async () => {
    await act(async () => {
      root.render(createElement(BabysittingDetailsCard, twoPending));
    });
    expect(host.textContent).toContain("طفل 1");
    expect(host.textContent).toContain("طفل 2");
    expect(host.textContent).not.toContain("آدم");
    expect(host.textContent).toContain(ar.babysittingBooking.namesAfterConfirm);
  });

  it("shows both names after acceptance", async () => {
    await act(async () => {
      root.render(createElement(BabysittingDetailsCard, twoConfirmed));
    });
    expect(host.textContent).toContain("آدم");
    expect(host.textContent).toContain("سارة");
    expect(host.textContent).not.toContain(ar.babysittingBooking.namesAfterConfirm);
  });
});