import { describe, expect, it, vi } from "vitest";
import { resolveWorkspace, stackRedirect } from "@/lib/workspace";

vi.mock("@/lib/supabase", () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: async () => ({ data: [{ role: "admin" }], error: null }),
      }),
    }),
  },
  appConfig: { webOrigin: "https://example.com" },
}));

describe("resolveWorkspace errors", () => {
  it("throws when the roles query fails instead of defaulting to customer", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase", () => ({
      supabase: {
        from: () => ({
          select: () => ({
            eq: async () => ({ data: null, error: new Error("network") }),
          }),
        }),
      },
      appConfig: { webOrigin: "https://example.com" },
    }));
    const mod = await import("@/lib/workspace");
    await expect(mod.resolveWorkspace("user-1")).rejects.toThrow("network");
    vi.doUnmock("@/lib/supabase");
  });
});

describe("mobile admin account routing", () => {
  it("resolves admin workspace for admin-only roles", async () => {
    await expect(resolveWorkspace("user-1")).resolves.toEqual({
      workspace: "admin",
      roles: ["admin"],
    });
  });
});

describe("one account, one role: stack redirects", () => {
  it("lets each account stay in its own stack", () => {
    expect(stackRedirect("customer", "customer")).toBeNull();
    expect(stackRedirect("provider", "provider")).toBeNull();
  });

  it("sends a provider who opens a customer screen (family members, booking) to the dashboard", () => {
    expect(stackRedirect("customer", "provider")).toBe("/dashboard");
  });

  it("sends a customer who opens a provider screen to the customer home", () => {
    expect(stackRedirect("provider", "customer")).toBe("/home");
  });

  it("sends an admin from either stack to the web workspace notice", () => {
    expect(stackRedirect("customer", "admin")).toBe("/workspace-on-web");
    expect(stackRedirect("provider", "admin")).toBe("/workspace-on-web");
  });

  it("resolves a provider who also has a customer role as a provider", async () => {
    vi.resetModules();
    vi.doMock("@/lib/supabase", () => ({
      supabase: {
        from: () => ({
          select: () => ({
            eq: async () => ({ data: [{ role: "customer" }, { role: "provider" }], error: null }),
          }),
        }),
      },
      appConfig: { webOrigin: "https://example.com" },
    }));
    const mod = await import("@/lib/workspace");
    await expect(mod.resolveWorkspace("user-2")).resolves.toMatchObject({ workspace: "provider" });
    vi.doUnmock("@/lib/supabase");
  });
});
