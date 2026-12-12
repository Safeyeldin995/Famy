import { describe, expect, it, vi } from "vitest";
import { resolveWorkspace } from "@/lib/workspace";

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
