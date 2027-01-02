import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";

const nav = vi.fn();
const updateProfile = vi.fn(async () => ({}));
const createAddress = vi.fn(async (input: Record<string, unknown>) => input);
const zayedZones = [
  {
    id: "z",
    name_en: "Sheikh Zayed",
    name_ar: "الشيخ زايد",
    boundary_type: "polygon" as const,
    polygon: [
      { lat: 30.0685, lng: 30.9325 },
      { lat: 30.0881, lng: 30.9723 },
      { lat: 30.0391, lng: 31.0383 },
      { lat: 30.0097, lng: 30.982 },
    ],
    center_lat: null,
    center_lng: null,
    radius_km: null,
  },
];
const state = vi.hoisted(() => ({
  addresses: [] as { id: string; is_default: boolean; area?: string }[],
  verifiedPhone: true,
}));

const query = <T,>(data: T) => ({
  data,
  isLoading: false,
  isSuccess: true,
  isFetching: false,
  isError: false,
  refetch: vi.fn(),
});

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (opts: unknown) => ({ options: opts }),
  useNavigate: () => nav,
  Link: ({ children, ...rest }: { children: ReactNode }) => <a {...rest}>{children}</a>,
}));
vi.mock("react-i18next", () => {
  const i18n = createInstance();
  void i18n.init({ lng: "ar", resources: { ar: { translation: ar } } });
  return { useTranslation: () => ({ t: i18n.t.bind(i18n), i18n }) };
});
vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn() } }));
vi.mock("@/lib/store", () => ({
  useApp: () => ({
    profile: { name: "", area: "", address: "", building: "", apartment: "", notes: "" },
    setProfile: vi.fn(),
  }),
}));
vi.mock("@/components/famio/AuthGate", () => ({
  AuthGate: ({ children }: { children: ReactNode }) => <>{children}</>,
}));
vi.mock("@/components/famio/LocationPicker", () => ({
  LocationPicker: ({ onChange }: { onChange: (pos: { lat: number; lng: number }) => void }) => (
    <button type="button" onClick={() => onChange({ lat: 30.03, lng: 30.98 })}>
      pin
    </button>
  ),
  isValidLatLng: (pos: { lat?: number | null; lng?: number | null }) =>
    typeof pos?.lat === "number" && typeof pos?.lng === "number",
}));
vi.mock("@/lib/db/queries", () => ({
  useUpdateProfile: () => ({ mutateAsync: updateProfile, isPending: false }),
  useCreateAddress: () => ({ mutateAsync: createAddress, isPending: false }),
  useUpdateAddress: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useAddresses: () => query(state.addresses),
  useMyProfile: () =>
    query(
      state.verifiedPhone
        ? { full_name: "", phone: "+201000000000", phone_verified: true }
        : { full_name: "", phone: null, phone_verified: false },
    ),
}));
vi.mock("@/lib/db/settings-queries", () => ({
  useServiceAreasSettings: () => query([{ name: "Sheikh Zayed", enabled: true }]),
}));
vi.mock("@/lib/geo/activeServiceZones", () => ({
  useActiveServiceZones: () => query(zayedZones),
}));

import { Route } from "../setup";

const Setup = Route.options.component as unknown as () => ReactNode;

describe("/setup address later (rendered)", () => {
  afterEach(() => {
    cleanup();
    state.addresses = [];
    nav.mockClear();
    updateProfile.mockClear();
    createAddress.mockClear();
  });

  it("stores the English area name when the customer picks a translated label", async () => {
    state.addresses = [];
    render(<Setup />);
    fireEvent.click(screen.getByRole("button", { name: ar.customerAreas.sheikhZayed }));
    fireEvent.change(screen.getByPlaceholderText(ar.setup.namePlaceholder), {
      target: { value: "منى التجربة" },
    });
    fireEvent.change(screen.getByPlaceholderText(ar.setup.addressPlaceholder), {
      target: { value: "شارع 22" },
    });
    fireEvent.click(screen.getByRole("button", { name: "pin" }));
    fireEvent.click(screen.getByRole("button", { name: ar.common.continue }));
    await waitFor(() => expect(createAddress).toHaveBeenCalled());
    const payload = createAddress.mock.calls[0]?.[0] as { area?: string };
    expect(payload.area).toBe("Sheikh Zayed");
    expect(payload.area).not.toBe(ar.customerAreas.sheikhZayed);
  });

  it("shows لاحقا for a new customer and saves the name on press", async () => {
    state.addresses = [];
    render(<Setup />);
    const later = screen.getByRole("button", { name: ar.setup.addressLater });
    expect(later).toBeTruthy();
    fireEvent.change(screen.getByPlaceholderText(ar.setup.namePlaceholder), {
      target: { value: "سارة التجربة" },
    });
    fireEvent.click(later);
    await waitFor(() => expect(updateProfile).toHaveBeenCalledWith({ full_name: "سارة التجربة" }));
    expect(nav).toHaveBeenCalledWith({ to: "/home" });
  });

  it("hides لاحقا when the customer already has a saved address", () => {
    state.addresses = [{ id: "addr-1", is_default: true, area: "Sheikh Zayed" }];
    render(<Setup />);
    expect(screen.queryByRole("button", { name: ar.setup.addressLater })).toBeNull();
  });
});