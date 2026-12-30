import type { ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";

const nav = vi.fn();
const updateProfile = vi.fn(async () => ({}));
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
  LocationPicker: () => null,
  isValidLatLng: () => false,
}));
vi.mock("@/lib/db/queries", () => ({
  useUpdateProfile: () => ({ mutateAsync: updateProfile, isPending: false }),
  useCreateAddress: () => ({ mutateAsync: vi.fn(), isPending: false }),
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
  useActiveServiceZones: () => query([]),
}));

import { Route } from "../setup";

const Setup = Route.options.component as unknown as () => ReactNode;

describe("/setup address later (rendered)", () => {
  afterEach(() => {
    cleanup();
    state.addresses = [];
    nav.mockClear();
    updateProfile.mockClear();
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