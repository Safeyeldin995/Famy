// @vitest-environment jsdom
import { createElement, type ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import ar from "@shared/i18n/locales/ar";

vi.mock("react-native", () => ({
  Pressable: ({ children, onPress }: { children?: ReactNode; onPress?: () => void }) =>
    createElement("button", { onClick: onPress }, children),
  View: ({ children }: { children?: ReactNode }) => createElement("div", null, children),
  StyleSheet: { create: <T,>(s: T) => s },
}));
vi.mock("lucide-react-native", () => ({}));
vi.mock("@/ui/Text", () => ({
  Text: ({ children }: { children?: ReactNode }) => createElement("span", null, children),
}));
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

describe("ProviderBookingCard babysitting request", () => {
  it("renders BabysittingDetailsCard for babysitting, not only supervision in meta", () => {
    render(
      <ProviderBookingCard
        request
        booking={{
          id: "b1",
          start_at: "2026-12-20T08:00:00Z",
          end_at: "2026-12-20T12:00:00Z",
          status: "pending",
          created_at: "2026-12-19T08:00:00Z",
          supervision_mode: "adult_present",
          babysitting_details: { home_presence: "family_present", pets: ["none"], tasks: ["play"] },
          child_count: 1,
          children: [],
          service: {
            name_ar: "جليسة",
            category: { slug: "babysitting" },
          },
          customer: { full_name: "Parent" },
        }}
      />,
    );
    expect(screen.getByTestId("mobile-babysitting-card")).toBeTruthy();
    expect(babysittingCardSpy).toHaveBeenCalled();
    expect(screen.queryByText(ar.bookFlow.supervision.providerLine.adult_present)).toBeNull();
  });
});