import { readFileSync } from "node:fs";
import { generateKeyPairSync, verify } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import {
  APPLE_REVOKE_URL,
  APPLE_TOKEN_URL,
  appleIdTokenSubject,
  captureAppleSignInToken,
  createAppleClientSecret,
  readAppleSignInConfig,
  REVOKE_MAX_ATTEMPTS,
  revokeAppleTokenForUser,
  type AppleSignInConfig,
} from "../appleSignInTokens.server";

// Throwaway P-256 key generated per run; Apple is mocked, nothing leaves the test.
const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
const CONFIG: AppleSignInConfig = {
  teamId: "TEAMID1234",
  keyId: "KEYID12345",
  privateKey: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  clientId: "com.famy.app",
};
const USER_ID = "user-apple-1";
const APPLE_SUB = "001234.abcdef.0001";

type Row = { user_id: string; refresh_token: string; client_id: string };

/** In-memory stand-in for the service-role client and the private token table. */
function fakeAdmin(opts?: {
  rows?: Row[];
  identities?: unknown[];
  readError?: boolean;
  deleteError?: boolean;
}) {
  const rows = new Map((opts?.rows ?? []).map((r) => [r.user_id, { ...r }]));
  const tables: string[] = [];
  const admin = {
    rows,
    tables,
    from: vi.fn((table: string) => {
      tables.push(table);
      return {
        select: () => ({
          eq: (_col: string, value: string) => ({
            maybeSingle: async () =>
              opts?.readError
                ? { data: null, error: { message: "read failed" } }
                : { data: rows.get(value) ?? null, error: null },
          }),
        }),
        delete: () => ({
          eq: async (_col: string, value: string) => {
            if (opts?.deleteError) return { error: { message: "delete failed" } };
            rows.delete(value);
            return { error: null };
          },
        }),
        upsert: async (row: Row) => {
          rows.set(row.user_id, {
            user_id: row.user_id,
            refresh_token: row.refresh_token,
            client_id: row.client_id,
          });
          return { error: null };
        },
      };
    }),
    auth: {
      admin: {
        getUserById: vi.fn(async () => ({
          data: {
            user: {
              identities: opts?.identities ?? [
                { provider: "apple", id: APPLE_SUB, identity_data: { sub: APPLE_SUB } },
              ],
            },
          },
          error: null,
        })),
      },
    },
  };
  return admin;
}

function idToken(sub: string) {
  const enc = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
  return `${enc({ alg: "RS256" })}.${enc({ sub, aud: "com.famy.app" })}.sig`;
}

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

const noSleep = async () => {};

describe("readAppleSignInConfig", () => {
  it("stays off until every Apple setting is present", () => {
    expect(readAppleSignInConfig({})).toBeNull();
    expect(
      readAppleSignInConfig({
        APPLE_TEAM_ID: "T",
        APPLE_KEY_ID: "K",
        APPLE_PRIVATE_KEY: "",
        APPLE_CLIENT_ID: "c",
      }),
    ).toBeNull();
    expect(
      readAppleSignInConfig({
        APPLE_TEAM_ID: "T",
        APPLE_KEY_ID: "K",
        APPLE_PRIVATE_KEY: "line-one\\nline-two",
        APPLE_CLIENT_ID: "com.famy.app",
      }),
    ).toEqual({
      teamId: "T",
      keyId: "K",
      privateKey: "line-one\nline-two",
      clientId: "com.famy.app",
    });
  });
});

describe("createAppleClientSecret", () => {
  it("is an ES256 JWT for Apple signed with the Apple key", () => {
    const jwt = createAppleClientSecret(CONFIG, CONFIG.clientId, 1_800_000_000);
    const [h, p, s] = jwt.split(".");
    expect(JSON.parse(Buffer.from(h!, "base64url").toString())).toEqual({
      alg: "ES256",
      kid: CONFIG.keyId,
      typ: "JWT",
    });
    expect(JSON.parse(Buffer.from(p!, "base64url").toString())).toEqual({
      iss: CONFIG.teamId,
      iat: 1_800_000_000,
      exp: 1_800_000_300,
      aud: "https://appleid.apple.com",
      sub: CONFIG.clientId,
    });
    const valid = verify(
      "sha256",
      Buffer.from(`${h}.${p}`),
      { key: publicKey, dsaEncoding: "ieee-p1363" },
      Buffer.from(s!, "base64url"),
    );
    expect(valid).toBe(true);
  });
});

describe("appleIdTokenSubject", () => {
  it("reads sub and rejects junk", () => {
    expect(appleIdTokenSubject(idToken(APPLE_SUB))).toBe(APPLE_SUB);
    expect(appleIdTokenSubject("nope")).toBeNull();
    expect(appleIdTokenSubject(undefined)).toBeNull();
  });
});

describe("captureAppleSignInToken", () => {
  it("exchanges the code and stores the refresh token for this user only", async () => {
    const admin = fakeAdmin();
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ refresh_token: "apple-refresh-1", id_token: idToken(APPLE_SUB) }),
    );
    const result = await captureAppleSignInToken({
      admin: admin as never,
      userId: USER_ID,
      authorizationCode: "one-time-code",
      config: CONFIG,
      fetchImpl,
    });
    expect(result).toEqual({ ok: true });
    expect(JSON.stringify(result)).not.toContain("apple-refresh-1");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(APPLE_TOKEN_URL);
    const form = new URLSearchParams(String(init.body));
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.get("code")).toBe("one-time-code");
    expect(form.get("client_id")).toBe("com.famy.app");
    expect(form.get("client_secret")?.split(".")).toHaveLength(3);
    expect(admin.tables).toEqual(["apple_sign_in_tokens"]);
    expect(admin.rows.get(USER_ID)).toEqual({
      user_id: USER_ID,
      refresh_token: "apple-refresh-1",
      client_id: "com.famy.app",
    });
  });

  it("refuses a code from a different Apple account", async () => {
    const admin = fakeAdmin();
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ refresh_token: "r", id_token: idToken("someone-else") }),
    );
    const result = await captureAppleSignInToken({
      admin: admin as never,
      userId: USER_ID,
      authorizationCode: "one-time-code",
      config: CONFIG,
      fetchImpl,
    });
    expect(result).toEqual({ ok: false, error: "identity_mismatch" });
    expect(admin.rows.size).toBe(0);
  });

  it("refuses users who did not sign in with Apple, without calling Apple", async () => {
    const admin = fakeAdmin({ identities: [{ provider: "google", id: "g-1" }] });
    const fetchImpl = vi.fn();
    const result = await captureAppleSignInToken({
      admin: admin as never,
      userId: USER_ID,
      authorizationCode: "one-time-code",
      config: CONFIG,
      fetchImpl,
    });
    expect(result).toEqual({ ok: false, error: "not_apple_user" });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("reports exchange_failed when Apple rejects the code", async () => {
    const admin = fakeAdmin();
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "invalid_grant" }, 400));
    const result = await captureAppleSignInToken({
      admin: admin as never,
      userId: USER_ID,
      authorizationCode: "one-time-code",
      config: CONFIG,
      fetchImpl,
    });
    expect(result).toEqual({ ok: false, error: "exchange_failed" });
    expect(admin.rows.size).toBe(0);
  });

  it("reports not_configured while the Apple settings are empty", async () => {
    const result = await captureAppleSignInToken({
      admin: fakeAdmin() as never,
      userId: USER_ID,
      authorizationCode: "one-time-code",
      config: null,
      fetchImpl: vi.fn(),
    });
    expect(result).toEqual({ ok: false, error: "not_configured" });
  });
});

describe("revokeAppleTokenForUser", () => {
  const stored: Row = {
    user_id: USER_ID,
    refresh_token: "apple-refresh-1",
    client_id: "com.famy.app",
  };

  it("revokes at Apple and deletes the stored token on success", async () => {
    const admin = fakeAdmin({ rows: [stored] });
    const fetchImpl = vi.fn(async () => new Response("", { status: 200 }));
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: CONFIG,
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("revoked");
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(APPLE_REVOKE_URL);
    const form = new URLSearchParams(String(init.body));
    expect(form.get("token")).toBe("apple-refresh-1");
    expect(form.get("token_type_hint")).toBe("refresh_token");
    expect(form.get("client_id")).toBe("com.famy.app");
    expect(admin.rows.has(USER_ID)).toBe(false);
    expect(logMonitoring).not.toHaveBeenCalled();
  });

  it("on an Apple error: does not throw, keeps the token and logs to admin monitoring", async () => {
    const admin = fakeAdmin({ rows: [stored] });
    const fetchImpl = vi.fn(async () => jsonResponse({ error: "invalid_client" }, 400));
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: CONFIG,
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("failed");
    // A 4xx will not change on retry.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(admin.rows.has(USER_ID)).toBe(true);
    expect(logMonitoring).toHaveBeenCalledTimes(1);
    const entry = (
      logMonitoring.mock.calls[0] as unknown as [{ messageSafe: string; contextLabel: string }]
    )[0];
    expect(entry.contextLabel).toBe("apple_token_revoke_failed");
    expect(entry.messageSafe).toContain("HTTP 400");
    expect(entry.messageSafe).not.toContain("apple-refresh-1");
    expect(entry.messageSafe).not.toContain(USER_ID);
  });

  it("retries Apple outages and network errors before giving up", async () => {
    const admin = fakeAdmin({ rows: [stored] });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 503 }))
      .mockRejectedValueOnce(new Error("socket hang up"));
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: CONFIG,
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("failed");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(admin.rows.has(USER_ID)).toBe(true);
    expect(logMonitoring).toHaveBeenCalledTimes(1);
  });

  it("bounds the worst case: at most 2 attempts, each with a 5 second timeout", async () => {
    expect(REVOKE_MAX_ATTEMPTS).toBe(2);
    const admin = fakeAdmin({ rows: [stored] });
    const timeout = vi.spyOn(AbortSignal, "timeout");
    const fetchImpl = vi.fn(async () => new Response("", { status: 503 }));
    await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: CONFIG,
      fetchImpl,
      logMonitoring: vi.fn(async () => {}),
      sleep: noSleep,
    });
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(timeout.mock.calls.map(([ms]) => ms)).toEqual([5_000, 5_000]);
    timeout.mockRestore();
  });

  it("gives the account deletion route an explicit maxDuration above the revoke worst case", () => {
    const config = readFileSync("vite.config.ts", "utf8");
    const match = config.match(/"\/api\/account\/delete":\s*\{\s*maxDuration:\s*(\d+)/);
    expect(match).not.toBeNull();
    const worstCaseSeconds = REVOKE_MAX_ATTEMPTS * 5 + 0.5;
    expect(Number(match![1])).toBeGreaterThanOrEqual(worstCaseSeconds * 3);
  });

  it("succeeds on a retry after a temporary Apple outage", async () => {
    const admin = fakeAdmin({ rows: [stored] });
    const fetchImpl = vi
      .fn()
      .mockResolvedValueOnce(new Response("", { status: 500 }))
      .mockResolvedValueOnce(new Response("", { status: 200 }));
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: CONFIG,
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("revoked");
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(admin.rows.has(USER_ID)).toBe(false);
    expect(logMonitoring).not.toHaveBeenCalled();
  });

  it("skips Apple when no token is stored", async () => {
    const admin = fakeAdmin();
    const fetchImpl = vi.fn();
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: CONFIG,
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("no_token");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(logMonitoring).not.toHaveBeenCalled();
  });

  it("logs a failure when a token is stored but the Apple settings are missing", async () => {
    const admin = fakeAdmin({ rows: [stored] });
    const fetchImpl = vi.fn();
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: null,
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("failed");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(admin.rows.has(USER_ID)).toBe(true);
    expect(logMonitoring).toHaveBeenCalledTimes(1);
  });

  it("logs a failure without calling Apple when the private key is unusable", async () => {
    const admin = fakeAdmin({ rows: [stored] });
    const fetchImpl = vi.fn();
    const logMonitoring = vi.fn(async () => {});
    const outcome = await revokeAppleTokenForUser({
      admin: admin as never,
      userId: USER_ID,
      config: { ...CONFIG, privateKey: "not-a-key" },
      fetchImpl,
      logMonitoring,
      sleep: noSleep,
    });
    expect(outcome).toBe("failed");
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(admin.rows.has(USER_ID)).toBe(true);
    expect(logMonitoring).toHaveBeenCalledTimes(1);
  });

  it("never throws, even when the token table cannot be read or the logger fails", async () => {
    const admin = fakeAdmin({ rows: [stored], readError: true });
    const logMonitoring = vi.fn(async () => {
      throw new Error("monitoring down");
    });
    await expect(
      revokeAppleTokenForUser({
        admin: admin as never,
        userId: USER_ID,
        config: CONFIG,
        fetchImpl: vi.fn(),
        logMonitoring,
        sleep: noSleep,
      }),
    ).resolves.toBe("failed");
  });
});
