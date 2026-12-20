import { describe, expect, it, vi } from "vitest";
import { sendAppleAuthorizationCode } from "../appleTokenCapture";

describe("sendAppleAuthorizationCode", () => {
  it("posts the code to the server with the user's session token", async () => {
    const fetchImpl = vi.fn(
      async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    );
    const ok = await sendAppleAuthorizationCode({
      authorizationCode: "apple-code-123",
      accessToken: "session-access",
      webOrigin: "https://famy.test/",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    expect(ok).toBe(true);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://famy.test/api/mobile/apple-token");
    expect(init.method).toBe("POST");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer session-access");
    expect(JSON.parse(String(init.body))).toEqual({ authorizationCode: "apple-code-123" });
  });

  it("skips the call without a code or a session", async () => {
    const fetchImpl = vi.fn();
    expect(
      await sendAppleAuthorizationCode({
        authorizationCode: null,
        accessToken: "t",
        webOrigin: "https://famy.test",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).toBe(false);
    expect(
      await sendAppleAuthorizationCode({
        authorizationCode: "code",
        accessToken: null,
        webOrigin: "https://famy.test",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).toBe(false);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("never throws when the server or network fails, so sign-in still completes", async () => {
    const failing = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(
      sendAppleAuthorizationCode({
        authorizationCode: "code",
        accessToken: "t",
        webOrigin: "https://famy.test",
        fetchImpl: failing as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);
    const serverError = vi.fn(async () => new Response("{}", { status: 502 }));
    await expect(
      sendAppleAuthorizationCode({
        authorizationCode: "code",
        accessToken: "t",
        webOrigin: "https://famy.test",
        fetchImpl: serverError as unknown as typeof fetch,
      }),
    ).resolves.toBe(false);
  });
});
