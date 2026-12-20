import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getRequestBearerUserId: vi.fn(async (): Promise<string | null> => null),
  captureAppleSignInToken: vi.fn(async () => ({ ok: true }) as const),
  supabaseAdmin: { marker: "service-client" },
}));

vi.mock("@/lib/auth/requestAuth.server", () => ({
  getRequestBearerUserId: mocks.getRequestBearerUserId,
}));
vi.mock("@/lib/auth/appleSignInTokens.server", () => ({
  captureAppleSignInToken: mocks.captureAppleSignInToken,
}));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin: mocks.supabaseAdmin }));

import { Route } from "@/routes/api.mobile.apple-token";

type Handler = (ctx: { request: Request }) => Promise<Response>;
const post = (Route.options.server as unknown as { handlers: { POST: Handler } }).handlers.POST;

function request(body: unknown) {
  return new Request("https://famy.test/api/mobile/apple-token", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

describe("POST /api/mobile/apple-token", () => {
  beforeEach(() => {
    mocks.getRequestBearerUserId.mockReset();
    mocks.captureAppleSignInToken.mockReset();
    mocks.captureAppleSignInToken.mockResolvedValue({ ok: true });
  });

  it("rejects anonymous callers without touching Apple or the token table", async () => {
    mocks.getRequestBearerUserId.mockResolvedValue(null);
    const res = await post({ request: request({ authorizationCode: "apple-one-time-code" }) });
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ ok: false, error: "unauthorized" });
    expect(mocks.captureAppleSignInToken).not.toHaveBeenCalled();
  });

  it("stores for the signed-in user and never returns the token", async () => {
    mocks.getRequestBearerUserId.mockResolvedValue("user-1");
    const res = await post({ request: request({ authorizationCode: "apple-one-time-code" }) });
    expect(res.status).toBe(200);
    expect(res.headers.get("Cache-Control")).toBe("no-store");
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ ok: true });
    expect(text).not.toMatch(/token|refresh/i);
    expect(mocks.captureAppleSignInToken).toHaveBeenCalledWith({
      admin: mocks.supabaseAdmin,
      userId: "user-1",
      authorizationCode: "apple-one-time-code",
    });
  });

  it("rejects a malformed body", async () => {
    mocks.getRequestBearerUserId.mockResolvedValue("user-1");
    const res = await post({ request: request({ authorizationCode: 42 }) });
    expect(res.status).toBe(400);
    expect(mocks.captureAppleSignInToken).not.toHaveBeenCalled();
  });

  it("maps a missing Apple setup to 503", async () => {
    mocks.getRequestBearerUserId.mockResolvedValue("user-1");
    mocks.captureAppleSignInToken.mockResolvedValue({
      ok: false,
      error: "not_configured",
    } as never);
    const res = await post({ request: request({ authorizationCode: "apple-one-time-code" }) });
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ ok: false, error: "not_configured" });
  });
});
