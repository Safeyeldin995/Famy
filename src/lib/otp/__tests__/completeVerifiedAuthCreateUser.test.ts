import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  setCookie: () => undefined,
  deleteCookie: () => undefined,
  getRequest: () => ({ headers: new Headers() }),
}));

const createUser = vi.hoisted(() => vi.fn());
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: () => Promise.resolve({ data: null, error: null }),
    auth: { admin: { createUser: (...a: unknown[]) => createUser(...a) } },
    from: () => ({
      select: () => ({
        in: () => ({
          eq: () => ({ is: () => ({ limit: () => Promise.resolve({ data: [], error: null }) }) }),
        }),
      }),
    }),
  },
}));

describe("completeVerifiedAuth createUser failures", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it.each([
    [
      "500 unexpected_failure",
      { status: 500, code: "unexpected_failure", message: "Database error" },
    ],
    ["unique violation", { status: 422, code: "23505", message: "profiles_phone_key" }],
    ["email_exists", { status: 422, code: "email_exists", message: "exists" }],
    ["phone_exists", { status: 422, code: "phone_exists", message: "exists" }],
  ])("maps %s to number_unavailable", async (_name, error) => {
    createUser.mockResolvedValue({ data: { user: null }, error });
    const { completeVerifiedAuth } = await import("@/lib/otp/otpHandlers.server");
    const { NUMBER_UNAVAILABLE_ERROR } = await import("@/lib/otp/authIdentifierConflict");
    await expect(
      completeVerifiedAuth({ phone: "+201012345678", purpose: "signup", role: "customer" }),
    ).rejects.toThrow(NUMBER_UNAVAILABLE_ERROR);
  });
});
