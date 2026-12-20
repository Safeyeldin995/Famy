import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APPLE_CODE_CAPTURE_TIMEOUT_MS,
  sendAppleAuthorizationCode,
  startAppleAuthorizationCodeCapture,
} from "../appleTokenCapture";

/** A fetch that never answers until its abort signal fires (a stalled connection). */
function stalledFetch() {
  return vi.fn(
    (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
      }),
  );
}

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

describe("Apple code capture never holds up sign-in", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("gives up after the timeout on a stalled connection", async () => {
    vi.useFakeTimers();
    const fetchImpl = stalledFetch();
    const pending = sendAppleAuthorizationCode({
      authorizationCode: "code",
      accessToken: "t",
      webOrigin: "https://famy.test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    let settled = false;
    void pending.then(() => {
      settled = true;
    });
    await vi.advanceTimersByTimeAsync(APPLE_CODE_CAPTURE_TIMEOUT_MS - 1);
    expect(settled).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(pending).resolves.toBe(false);
    const init = (fetchImpl.mock.calls[0] as unknown as [string, RequestInit])[1];
    expect(init.signal?.aborted).toBe(true);
  });

  it("the timeout is about 8 seconds", () => {
    expect(APPLE_CODE_CAPTURE_TIMEOUT_MS).toBe(8_000);
  });

  it("startAppleAuthorizationCodeCapture returns at once and sends the code right away", () => {
    vi.useFakeTimers();
    const fetchImpl = stalledFetch();
    const result = startAppleAuthorizationCodeCapture({
      authorizationCode: "apple-code-123",
      accessToken: "session-access",
      webOrigin: "https://famy.test",
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });
    // Synchronous return while the request is still in flight.
    expect(result).toBeUndefined();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://famy.test/api/mobile/apple-token");
    expect(JSON.parse(String(init.body))).toEqual({ authorizationCode: "apple-code-123" });
  });

  it("startAppleAuthorizationCodeCapture swallows failures (no unhandled rejection)", async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error("offline");
    });
    expect(() =>
      startAppleAuthorizationCodeCapture({
        authorizationCode: "code",
        accessToken: "t",
        webOrigin: "https://famy.test",
        fetchImpl: fetchImpl as unknown as typeof fetch,
      }),
    ).not.toThrow();
    await Promise.resolve();
    await Promise.resolve();
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });
});
