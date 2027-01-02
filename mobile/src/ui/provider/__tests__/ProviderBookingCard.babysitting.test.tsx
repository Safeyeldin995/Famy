// @vitest-environment jsdom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import ar from "@shared/i18n/locales/ar";

function pressable({
  children,
  onPress,
}: {
  children?: ReactNode;
  onPress?: () => void;
}) {
  return createElement("button", { onClick: onPress }, children);
}
function box({ children }: { children?: ReactNode }) {
  return createElement("div", null, children);
}
function text({ children }: { children?: ReactNode }) {
  return createElement("span", null, children);
}

vi.mock("react-native", () => ({ Pressable: pressable, View: box, StyleSheet: { create: <T,>(s: T) => s } }));
vi.mock("lucide-react-native", () => ({}));
vi.mock("@/ui/Text", () => ({ Text: text }));
vi.mock("@/ui/Page", () => ({ moneyTextStyle: () => ({}) }));
vi.mock("@/ui/theme", () => ({
  colors: { ink: "#000", brand: "#00f", border: "#ccc" },
  space: { xs: 4, sm: 8, md: 12 },
}));
vi.mock("../v5", () => ({
  LetterAvatar: () => null,
  StatusPill: ({ label }: { label: string }) => createElement("span", null, label),
  v5Card: {},
}));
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
vi.mock("expo-router", () => ({ router: { push: vi.fn() } }));
vi.mock("@/lib/bookingQueries", () => ({
  useBookingExpirySettings: () => ({ data: undefined }),
}));
vi.mock("../BookingRequestActions", () => ({ BookingRequestActions: () => null }));
vi.mock("@shared/booking/babysittingRecipient", () => ({
  isBabysittingCategorySlug: (slug: string | null | undefined) => slug === "babysitting",
}));
vi.mock("@shared/booking/supervisionMode", () => ({
  hasSupervisionNote: (v: string | null | undefined) => v === "adult_present" || v === "cameras",
  supervisionModeProviderLabel: () => "supervision-line",
}));

const babysittingCardSpy = vi.fn(() =>
  createElement("div", { "data-testid": "mobile-babysitting-card" }, "card"),
);
vi.mock("../BabysittingDetailsCard", () => ({
  BabysittingDetailsCard: (...args: unknown[]) => babysittingCardSpy(...args),
}));

import { ProviderBookingCard } from "../ProviderBookingCard";

let root: Root;
let host: HTMLDivElement;

describe("ProviderBookingCard babysitting request", () => {
  beforeEach(() => {
    babysittingCardSpy.mockClear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    root.unmount();
    host.remove();
  });

  it("renders BabysittingDetailsCard for babysitting, not supervision in meta", async () => {
    await act(async () => {
      root.render(
        createElement(ProviderBookingCard, {
          request: true,
          booking: {
            id: "b1",
            start_at: "2026-12-20T08:00:00Z",
            end_at: "2026-12-20T12:00:00Z",
            status: "pending",
            created_at: "2026-12-19T08:00:00Z",
            supervision_mode: "adult_present",
            babysitting_details: {
              home_presence: "family_present",
              pets: ["none"],
              tasks: ["play"],
            },
            child_count: 1,
            children: [],
            service: {
              name_ar: "جليسة",
              category: { slug: "babysitting" },
            },
            customer: { full_name: "Parent" },
          },
        }),
      );
    });
    expect(host.querySelector('[data-testid="mobile-babysitting-card"]')).toBeTruthy();
    expect(babysittingCardSpy).toHaveBeenCalled();
    expect(host.textContent ?? "").not.toContain(ar.bookFlow.supervision.providerLine.adult_present);
  });

  it("does not show the party child name line on babysitting requests", async () => {
    await act(async () => {
      root.render(
        createElement(ProviderBookingCard, {
          request: true,
          booking: {
            id: "b2",
            start_at: "2026-12-20T08:00:00Z",
            end_at: "2026-12-20T12:00:00Z",
            status: "pending",
            created_at: "2026-12-19T08:00:00Z",
            child_count: 2,
            children: [],
            babysitting_details: {
              children: [
                { position: 1, age_group: "toddler", special_needs: false },
                { position: 2, age_group: "preschool", special_needs: false },
              ],
            },
            service: {
              name_ar: "جليسة",
              category: { slug: "babysitting" },
            },
            customer: { full_name: "Parent" },
            party: {
              zone_name_ar: "زايد",
              member_first_name: "آدم",
              member_age_years: 2,
            },
          },
        }),
      );
    });
    expect(host.textContent ?? "").not.toContain("آدم");
    expect(babysittingCardSpy).toHaveBeenCalled();
  });
});