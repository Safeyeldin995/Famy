import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@tanstack/react-start/server", () => ({
  getCookie: () => undefined,
  setCookie: () => undefined,
  deleteCookie: () => undefined,
  getRequest: () => ({ headers: new Headers() }),
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: {} }));

import { saveSignupAvatarStyle } from "../otpHandlers.server";

function fakeClient(result: { error: unknown } | Error) {
  const calls: { table: string; values: unknown; column: string; value: string }[] = [];
  const client = {
    from: (table: string) => ({
      update: (values: unknown) => ({
        eq: async (column: string, value: string) => {
          calls.push({ table, values, column, value });
          if (result instanceof Error) throw result;
          return result;
        },
      }),
    }),
  };
  return { client: client as never, calls };
}

afterEach(() => vi.restoreAllMocks());

describe("saveSignupAvatarStyle", () => {
  it("saves the gender on the signed-up user's own profile row", async () => {
    const { client, calls } = fakeClient({ error: null });
    await expect(saveSignupAvatarStyle(client, "user-1", "female")).resolves.toBe(true);
    expect(calls).toEqual([
      { table: "profiles", values: { avatar_style: "female" }, column: "id", value: "user-1" },
    ]);
  });

  it("logs without details and keeps the sign-up when the write fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const failed = fakeClient({ error: { message: "user-1 secret detail" } });
    await expect(saveSignupAvatarStyle(failed.client, "user-1", "male")).resolves.toBe(false);
    const thrown = fakeClient(new Error("network"));
    await expect(saveSignupAvatarStyle(thrown.client, "user-1", "male")).resolves.toBe(false);
    expect(log).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(log.mock.calls)).not.toContain("user-1");
  });
});
