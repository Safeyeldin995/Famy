import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

const navigate = vi.fn();
const authState = {
  loading: true,
  isAuthenticated: false,
  user: null as { id: string } | null,
  rolesError: false,
  rolesUserId: null as string | null,
  roles: [] as string[],
};

vi.mock("@tanstack/react-router", () => ({ useNavigate: () => navigate }));
vi.mock("@/lib/auth/useAuth", () => ({ useAuth: () => authState }));

type State = {
  loading?: boolean;
  signedIn?: boolean;
  rolesLoaded?: boolean;
  rolesError?: boolean;
  roles?: string[];
};

async function runGuard(state: State, expectedTarget: "/admin" | "/pro" | null) {
  const signedIn = state.signedIn ?? true;
  Object.assign(authState, {
    loading: state.loading ?? false,
    isAuthenticated: signedIn,
    user: signedIn ? { id: "user-1" } : null,
    rolesError: state.rolesError ?? false,
    rolesUserId: signedIn && (state.rolesLoaded ?? true) ? "user-1" : null,
    roles: state.roles ?? [],
  });
  navigate.mockClear();
  const { useProviderOnlyCustomerRedirect } = await import("@/lib/auth/providerOnlyCustomerGuard");
  const { result } = renderHook(() => useProviderOnlyCustomerRedirect());
  if (expectedTarget) {
    await waitFor(() =>
      expect(navigate).toHaveBeenCalledWith({ to: expectedTarget, replace: true }),
    );
  } else {
    await waitFor(() => expect(navigate).not.toHaveBeenCalled());
  }
  return result.current;
}

describe("customerPageRedirect (one account, one role)", () => {
  it("sends admins to /admin and providers to /pro, keeps everyone else", async () => {
    const { customerPageRedirect } = await import("@/lib/auth/providerOnlyCustomerGuard");
    expect(customerPageRedirect("admin")).toBe("/admin");
    expect(customerPageRedirect("provider")).toBe("/pro");
    expect(customerPageRedirect("customer")).toBeNull();
    expect(customerPageRedirect("guest")).toBeNull();
    expect(customerPageRedirect("loading")).toBeNull();
    expect(customerPageRedirect("unknown")).toBeNull();
    expect(customerPageRedirect("none")).toBeNull();
  });
});

describe("useProviderOnlyCustomerRedirect", () => {
  beforeEach(() => {
    navigate.mockClear();
  });

  it("does not redirect while auth is hydrating", async () => {
    const result = await runGuard({ loading: true, roles: ["provider"] }, null);
    expect(result).toEqual({ blocking: true, redirecting: false });
  });

  it("does not redirect while roles are loading", async () => {
    const result = await runGuard({ rolesLoaded: false, roles: [] }, null);
    expect(result).toEqual({ blocking: true, redirecting: false });
  });

  it("redirects provider accounts away from customer routes", async () => {
    const result = await runGuard({ roles: ["provider"] }, "/pro");
    expect(result).toEqual({ blocking: true, redirecting: true });
  });

  it("redirects a provider that also has a customer role (one account, one role)", async () => {
    const result = await runGuard({ roles: ["customer", "provider"] }, "/pro");
    expect(result.redirecting).toBe(true);
  });

  it("redirects admin accounts to the staff portal, also with a customer role", async () => {
    expect((await runGuard({ roles: ["admin"] }, "/admin")).redirecting).toBe(true);
    expect((await runGuard({ roles: ["admin", "customer"] }, "/admin")).redirecting).toBe(true);
  });

  it("lets customers and guests open customer routes", async () => {
    expect(await runGuard({ roles: ["customer"] }, null)).toEqual({
      blocking: false,
      redirecting: false,
    });
    expect(await runGuard({ signedIn: false }, null)).toEqual({
      blocking: false,
      redirecting: false,
    });
  });

  it("fails open when role lookup errors so customers are not locked out", async () => {
    const result = await runGuard({ rolesError: true, roles: [] }, null);
    expect(result).toEqual({ blocking: false, redirecting: false });
  });
});
