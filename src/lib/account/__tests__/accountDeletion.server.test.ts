import { beforeEach, describe, expect, it, vi } from "vitest";
import { isPasswordValid } from "@/lib/auth/passwordRule";

const cryptoMock = vi.hoisted(() => ({ digitless: false }));
vi.mock("node:crypto", async (orig) => {
  const actual = await orig<typeof import("node:crypto")>();
  return {
    ...actual,
    randomBytes: (n: number) =>
      cryptoMock.digitless ? Buffer.alloc(n, 0x41) : actual.randomBytes(n),
  };
});

const appleRevoke = vi.hoisted(() => ({ revokeAppleTokenForUser: vi.fn(async () => "no_token") }));
vi.mock("@/lib/auth/appleSignInTokens.server", () => appleRevoke);
import {
  finalizeDeletedAuthUser,
  parseAnonymizeStoragePaths,
  removeAnonymizedStorageObjects,
  runAccountDeletion,
} from "../accountDeletion.server";

describe("parseAnonymizeStoragePaths", () => {
  it("keeps only valid bucket/path pairs", () => {
    expect(
      parseAnonymizeStoragePaths({
        storage_paths: [
          { bucket: "avatars", path: "a.jpg" },
          { bucket: "", path: "x" },
          { bucket: "provider-documents", path: "doc.pdf" },
        ],
      }),
    ).toEqual([
      { bucket: "avatars", path: "a.jpg" },
      { bucket: "provider-documents", path: "doc.pdf" },
    ]);
  });
});

function adminRoleClient(isAdmin: boolean) {
  const chain = {
    eq: vi.fn(() => chain),
    limit: vi.fn(async () => ({ data: isAdmin ? [{ role: "admin" }] : [], error: null })),
  };
  return {
    from: vi.fn(() => ({
      select: vi.fn(() => chain),
    })),
  };
}

describe("runAccountDeletion", () => {
  it("blocks admin users via user_roles before RPC", async () => {
    const supabaseUser = { rpc: vi.fn() };
    const supabaseAdmin = {
      ...adminRoleClient(true),
      rpc: vi.fn(),
      storage: { from: vi.fn() },
      auth: { admin: { updateUserById: vi.fn() } },
    };

    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: "admin-user",
    });

    expect(result).toEqual({ ok: false, error: "admin_not_allowed", status: 403 });
    expect(supabaseUser.rpc).not.toHaveBeenCalled();
    expect(supabaseAdmin.rpc).not.toHaveBeenCalled();
  });

  it("returns a general answer for a reason it does not know", async () => {
    const result = await runAccountDeletion({
      supabaseUser: {
        rpc: vi.fn(async () => ({ data: { ok: false, reason: "something_new" }, error: null })),
      } as never,
      supabaseAdmin: { ...adminRoleClient(false), rpc: vi.fn() } as never,
      userId: "user-1",
    });
    expect(result).toEqual({ ok: false, error: "deletion_blocked", status: 409 });
  });

  it.each([
    [
      { ok: false, reason: "under_review" },
      { ok: false, error: "under_review", status: 409 },
    ],
    [{ ok: true }, { ok: false, error: "deletion_failed", status: 500 }],
  ])("asks for the reason when the deletion itself is refused: %j", async (second, expected) => {
    const rpc = vi
      .fn()
      .mockResolvedValueOnce({ data: { ok: true }, error: null })
      .mockResolvedValueOnce({ data: second, error: null });
    const result = await runAccountDeletion({
      supabaseUser: { rpc } as never,
      supabaseAdmin: {
        ...adminRoleClient(false),
        rpc: vi.fn(async () => ({ data: null, error: { message: "account_deletion_blocked" } })),
      } as never,
      userId: "user-1",
    });
    expect(result).toEqual(expected);
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it.each(["active_bookings", "under_review"])(
    "returns %s when the eligibility RPC blocks",
    async (reason) => {
      const supabaseUser = {
        rpc: vi.fn(async (name: string) => {
          expect(name).toBe("account_deletion_check");
          return { data: { ok: false, reason }, error: null };
        }),
      };
      const supabaseAdmin = {
        ...adminRoleClient(false),
        rpc: vi.fn(),
        storage: { from: vi.fn() },
        auth: { admin: { updateUserById: vi.fn() } },
      };

      const result = await runAccountDeletion({
        supabaseUser: supabaseUser as never,
        supabaseAdmin: supabaseAdmin as never,
        userId: "user-1",
      });

      expect(result).toEqual({ ok: false, error: reason, status: 409 });
      expect(supabaseAdmin.rpc).not.toHaveBeenCalled();
    },
  );

  it("allows a plain customer when check passes", async () => {
    const remove = vi.fn(async () => ({ error: null }));
    const updateUserById = vi.fn(async () => ({ error: null }));
    const supabaseUser = {
      rpc: vi.fn(async (name: string) => {
        expect(name).toBe("account_deletion_check");
        return { data: { ok: true }, error: null };
      }),
    };
    const supabaseAdmin = {
      ...adminRoleClient(false),
      rpc: vi.fn(async () => ({ data: { storage_paths: [] }, error: null })),
      storage: { from: vi.fn(() => ({ remove })) },
      auth: { admin: { updateUserById } },
    };

    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: "00000000-0000-0000-0000-000000000001",
    });

    expect(result).toEqual({ ok: true });
  });

  it("anonymizes, removes storage, and bans auth on success", async () => {
    const remove = vi.fn(async () => ({ error: null }));
    const updateUserById = vi.fn(async () => ({ error: null }));
    const supabaseUser = {
      rpc: vi.fn(async () => ({ data: { ok: true }, error: null })),
    };
    const supabaseAdmin = {
      ...adminRoleClient(false),
      rpc: vi.fn(async () => ({
        data: {
          storage_paths: [
            { bucket: "avatars", path: "00000000-0000-0000-0000-000000000099/x.jpg" },
          ],
        },
        error: null,
      })),
      storage: { from: vi.fn(() => ({ remove })) },
      auth: { admin: { updateUserById } },
    };

    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: "00000000-0000-0000-0000-000000000099",
    });

    expect(result).toEqual({ ok: true });
    expect(remove).toHaveBeenCalledWith(["00000000-0000-0000-0000-000000000099/x.jpg"]);
    expect(updateUserById).toHaveBeenCalledWith(
      "00000000-0000-0000-0000-000000000099",
      expect.objectContaining({
        email: "deleted-00000000-0000-0000-0000-000000000099@famio.local",
        phone: "",
        ban_duration: "876000h",
      }),
    );
    expect(supabaseAdmin.rpc).toHaveBeenCalledWith("scrub_deleted_auth_identities", {
      p_user_id: "00000000-0000-0000-0000-000000000099",
    });
  });
});

describe("runAccountDeletion: Sign in with Apple revoke (issue #509)", () => {
  const USER = "00000000-0000-0000-0000-000000000077";

  function successClients() {
    const supabaseUser = { rpc: vi.fn(async () => ({ data: { ok: true }, error: null })) };
    const supabaseAdmin = {
      ...adminRoleClient(false),
      rpc: vi.fn(async () => ({ data: { storage_paths: [] }, error: null })),
      storage: { from: vi.fn(() => ({ remove: vi.fn(async () => ({ error: null })) })) },
      auth: { admin: { updateUserById: vi.fn(async () => ({ error: null })) } },
    };
    return { supabaseUser, supabaseAdmin };
  }

  beforeEach(() => {
    appleRevoke.revokeAppleTokenForUser.mockReset();
    appleRevoke.revokeAppleTokenForUser.mockResolvedValue("no_token");
  });

  it("revokes the stored Apple token with the service client after every deletion step", async () => {
    const { supabaseUser, supabaseAdmin } = successClients();
    appleRevoke.revokeAppleTokenForUser.mockImplementation(async () => {
      // Runs only after the account is anonymised, banned and scrubbed.
      expect(supabaseAdmin.rpc).toHaveBeenCalledWith("scrub_deleted_auth_identities", {
        p_user_id: USER,
      });
      expect(supabaseAdmin.auth.admin.updateUserById).toHaveBeenCalled();
      return "revoked";
    });
    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: USER,
    });
    expect(result).toEqual({ ok: true });
    expect(appleRevoke.revokeAppleTokenForUser).toHaveBeenCalledTimes(1);
    expect(appleRevoke.revokeAppleTokenForUser).toHaveBeenCalledWith({
      admin: supabaseAdmin,
      userId: USER,
    });
  });

  it("deletion still succeeds when the Apple revoke fails", async () => {
    const { supabaseUser, supabaseAdmin } = successClients();
    appleRevoke.revokeAppleTokenForUser.mockResolvedValue("failed");
    await expect(
      runAccountDeletion({
        supabaseUser: supabaseUser as never,
        supabaseAdmin: supabaseAdmin as never,
        userId: USER,
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("deletion still succeeds when the Apple revoke step throws", async () => {
    const { supabaseUser, supabaseAdmin } = successClients();
    appleRevoke.revokeAppleTokenForUser.mockRejectedValue(new Error("apple down"));
    await expect(
      runAccountDeletion({
        supabaseUser: supabaseUser as never,
        supabaseAdmin: supabaseAdmin as never,
        userId: USER,
      }),
    ).resolves.toEqual({ ok: true });
  });

  it("does not revoke when the deletion itself fails", async () => {
    const { supabaseUser, supabaseAdmin } = successClients();
    supabaseAdmin.rpc.mockImplementation(
      async () => ({ data: null, error: { message: "boom" } }) as never,
    );
    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: USER,
    });
    expect(result).toEqual({ ok: false, error: "deletion_failed", status: 500 });
    expect(appleRevoke.revokeAppleTokenForUser).not.toHaveBeenCalled();
  });
});

describe("runAccountDeletion: only files in the person's own folders are removed", () => {
  const USER = "00000000-0000-0000-0000-000000000055";
  const PROVIDER = "00000000-0000-0000-0000-000000000056";
  const OTHER = "00000000-0000-0000-0000-000000000057";

  function clients(providers: { data: { id: string }[] | null; error: unknown }) {
    const removed: Record<string, string[]> = {};
    const supabaseUser = { rpc: vi.fn(async () => ({ data: { ok: true }, error: null })) };
    const supabaseAdmin = {
      from: vi.fn((table: string) => ({
        select: () => {
          const result = table === "providers" ? providers : { data: [], error: null };
          const chain = {
            eq: () => chain,
            limit: async () => result,
            then: (done: (value: unknown) => unknown) => Promise.resolve(result).then(done),
          };
          return chain;
        },
      })),
      rpc: vi.fn(async () => ({
        data: {
          storage_paths: [
            { bucket: "avatars", path: `${USER}/a.jpg` },
            { bucket: "avatars", path: `${OTHER}/a.jpg` },
            { bucket: "avatars", path: `${USER}/../${OTHER}/a.jpg` },
            { bucket: "avatars", path: `${USER}-x/a.jpg` },
            { bucket: "provider-documents", path: `${PROVIDER}/id.jpg` },
            { bucket: "provider-documents", path: `${USER}/id.jpg` },
            { bucket: "provider-credentials", path: `${PROVIDER}/cert.pdf` },
            { bucket: "provider-credentials", path: `${OTHER}/cert.pdf` },
            { bucket: "payment-proofs", path: `${USER}/proof.jpg` },
          ],
        },
        error: null,
      })),
      storage: {
        from: (bucket: string) => ({
          remove: vi.fn(async (paths: string[]) => {
            removed[bucket] = paths;
            return { error: null };
          }),
        }),
      },
      auth: { admin: { updateUserById: vi.fn(async () => ({ error: null })) } },
    };
    return { supabaseUser, supabaseAdmin, removed };
  }

  it("skips every other path and still completes the deletion", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { supabaseUser, supabaseAdmin, removed } = clients({
      data: [{ id: PROVIDER }],
      error: null,
    });
    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: USER,
    });
    expect(result).toEqual({ ok: true });
    expect(removed).toEqual({
      avatars: [`${USER}/a.jpg`],
      "provider-documents": [`${PROVIDER}/id.jpg`],
      "provider-credentials": [`${PROVIDER}/cert.pdf`],
    });
  });

  it("stops for a retry when the provider folder cannot be read, removing nothing", async () => {
    vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { supabaseUser, supabaseAdmin, removed } = clients({ data: null, error: new Error("x") });
    const result = await runAccountDeletion({
      supabaseUser: supabaseUser as never,
      supabaseAdmin: supabaseAdmin as never,
      userId: USER,
    });
    expect(result).toEqual({ ok: false, error: "deletion_failed", status: 500 });
    expect(removed).toEqual({});
  });
});

describe("storage helpers", () => {
  it("groups paths by bucket before remove", async () => {
    const remove = vi.fn(async () => ({ error: null }));
    const from = vi.fn(() => ({ remove }));
    await removeAnonymizedStorageObjects({ storage: { from } } as never, [
      { bucket: "avatars", path: "a.jpg" },
      { bucket: "avatars", path: "b.jpg" },
      { bucket: "provider-documents", path: "doc.pdf" },
    ]);
    expect(from).toHaveBeenCalledWith("avatars");
    expect(from).toHaveBeenCalledWith("provider-documents");
    expect(remove).toHaveBeenCalledWith(["a.jpg", "b.jpg"]);
    expect(remove).toHaveBeenCalledWith(["doc.pdf"]);
  });

  it("sets deleted auth email and ban", async () => {
    const updateUserById = vi.fn(async () => ({ error: null }));
    await finalizeDeletedAuthUser({ auth: { admin: { updateUserById } } }, "abc");
    expect(updateUserById).toHaveBeenCalledWith(
      "abc",
      expect.objectContaining({ email: "deleted-abc@famio.local", ban_duration: "876000h" }),
    );
  });

  it("sets a password that follows the server password rule even when the random text has no digit", async () => {
    cryptoMock.digitless = true;
    try {
      const updateUserById = vi.fn(async () => ({ error: null }));
      await finalizeDeletedAuthUser({ auth: { admin: { updateUserById } } }, "abc");
      const attrs = (updateUserById.mock.calls[0] as unknown as [string, { password: string }])[1];
      expect(/[0-9]/.test(attrs.password.replace(/(a1)$/, ""))).toBe(false);
      expect(isPasswordValid(attrs.password)).toBe(true);
    } finally {
      cryptoMock.digitless = false;
    }
  });
});
