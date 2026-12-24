import type { Event } from "@sentry/core";
import { describe, expect, it } from "vitest";
import { scrubSentryEvent } from "../scrub";

describe("scrubSentryEvent", () => {
  it("redacts phone numbers and emails in messages", () => {
    const event = scrubSentryEvent({
      message: "failed for user 01012345678 and test@example.com",
    });
    expect(event.message).not.toContain("01012345678");
    expect(event.message).not.toContain("test@example.com");
    expect(event.message).toContain("[redacted]");
  });

  it("redacts exception.values[].value", () => {
    const event = scrubSentryEvent({
      exception: {
        values: [{ type: "AuthError", value: "OTP failed for 01012345678 user@example.com" }],
      },
    });
    expect(event.exception?.values?.[0]?.value).not.toContain("01012345678");
    expect(event.exception?.values?.[0]?.value).toContain("[redacted]");
  });

  it("scrubs nested breadcrumb and context strings", () => {
    const event = scrubSentryEvent({
      breadcrumbs: [{ message: "nav", data: { route: "/user/01012345678" } }],
      extra: { detail: "token eyJhbGciOiJIUzI1NiJ9.x.y" },
    });
    expect(event.breadcrumbs?.[0]?.data?.route).toContain("[redacted]");
    expect(String(event.breadcrumbs?.[0]?.data?.route)).not.toContain("01012345678");
    expect(event.extra?.detail).toContain("[redacted]");
  });

  it("redacts structured secret keys in breadcrumbs and contexts before recursing", () => {
    const event = scrubSentryEvent({
      breadcrumbs: [
        {
          message: "[MockOTPProvider]",
          data: {
            phone: "+201012345678",
            otp: "654321",
            purpose: "login",
            timestamp: "2026-01-01T00:00:00.000Z",
          },
        },
      ],
      contexts: {
        auth: {
          password: "example-password",
          token: "opaque-token",
          otp: "654321",
          secret: "shh",
          authorization: "Bearer xyz",
          apiKey: "key-123",
          nested: { email: "leak@example.com", ok: "visible" },
        },
      },
      extra: { phoneNumber: "01099998888" },
    });
    const data = event.breadcrumbs?.[0]?.data as Record<string, unknown>;
    expect(data.phone).toBe("[redacted]");
    expect(data.otp).toBe("[redacted]");
    expect(data.purpose).toBe("login");
    expect(data.timestamp).toBe("2026-01-01T00:00:00.000Z");
    const auth = event.contexts?.auth as Record<string, unknown>;
    expect(auth.password).toBe("[redacted]");
    expect(auth.token).toBe("[redacted]");
    expect(auth.otp).toBe("[redacted]");
    expect(auth.secret).toBe("[redacted]");
    expect(auth.authorization).toBe("[redacted]");
    expect(auth.apiKey).toBe("[redacted]");
    const nested = auth.nested as Record<string, unknown>;
    expect(nested.email).toBe("[redacted]");
    expect(nested.ok).toBe("visible");
    expect(event.extra?.phoneNumber).toBe("[redacted]");
  });

  it("scrubs request url, query_string, headers, and data", () => {
    const event = scrubSentryEvent({
      message: "route error",
      request: {
        url: "/login?phone=01012345678&next=%2Fhome",
        query_string: "phone=01012345678&email=test@example.com",
        headers: {
          Cookie: "sb=eyJhbGciOiJIUzI1NiJ9.x",
          Authorization: "Bearer super-secret",
          "X-Custom": "ok",
        },
        data: { password: "pw", note: "user 01099998888" },
        cookies: { session: "secret-cookie" },
      },
    });
    expect(event.request?.url).not.toContain("01012345678");
    expect(event.request?.url).toMatch(/phone=(%5Bredacted%5D|\[redacted\])/);
    expect(event.request?.query_string).not.toContain("01012345678");
    expect(event.request?.query_string).toMatch(/phone=(%5Bredacted%5D|\[redacted\])/);
    expect(event.request?.headers?.Cookie).toBe("[redacted]");
    expect(event.request?.headers?.Authorization).toBe("[redacted]");
    expect(event.request?.headers?.["X-Custom"]).toBe("ok");
    const data = event.request?.data as Record<string, unknown>;
    expect(data.password).toBe("[redacted]");
    expect(String(data.note)).toContain("[redacted]");
    expect(event.request?.cookies).toEqual({ session: "[redacted]" });
  });

  it("strips user PII fields", () => {
    const event = scrubSentryEvent({
      user: {
        id: "user-123",
        email: "test@example.com",
        username: "Ahmed",
        ip_address: "1.2.3.4",
      },
    });
    expect(event.user?.id).toBe("[redacted]");
    expect(event.user?.email).toBeUndefined();
    expect(event.user?.username).toBeUndefined();
    expect(event.user?.ip_address).toBeUndefined();
  });

  it("scrubs performance traces: transaction names, span descriptions and span data (#732)", () => {
    const id = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
    const event = scrubSentryEvent({
      type: "transaction",
      transaction: `/online/auth/callback?code=secret-oauth-code&next=/online`,
      spans: [
        {
          description: `GET https://x.supabase.co/rest/v1/bookings?id=eq.${id}&access_token=abc`,
          data: { "http.url": `https://famyeg.com/online/lessons/${id}?code=one-time` },
        },
      ],
    } as never) as unknown as {
      transaction: string;
      spans: Array<{ description: string; data: Record<string, string> }>;
    };
    expect(event.transaction).not.toContain("secret-oauth-code");
    expect(event.transaction).toContain("/online/auth/callback");
    expect(event.spans[0].description).not.toContain(id);
    expect(event.spans[0].description).not.toContain("access_token=abc");
    expect(event.spans[0].data["http.url"]).not.toContain(id);
    expect(event.spans[0].data["http.url"]).not.toContain("one-time");
  });

  it("scrubs OAuth tokens in URL fragments and famy:// links", () => {
    const access = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2ln";
    const refresh = "v1refreshsecret123";
    const callback = `famy://auth/callback#access_token=${access}&expires_in=3600&refresh_token=${refresh}&token_type=bearer`;
    const event = scrubSentryEvent({
      message: `deep link ${callback}`,
      breadcrumbs: [
        { message: `opened ${callback}`, data: { url: callback } },
        { message: "web", data: { to: `https://famyeg.com/auth/callback#access_token=${access}&refresh_token=${refresh}` } },
      ],
      exception: { values: [{ type: "Error", value: `bad link ${callback}` }] },
      request: { url: `https://famyeg.com/auth/callback?lang=ar#access_token=${access}&refresh_token=${refresh}` },
      transaction: `/auth/callback#access_token=${access}&refresh_token=${refresh}`,
    });
    const all = JSON.stringify(event);
    expect(all).not.toContain(access);
    expect(all).not.toContain(refresh);
    expect(event.breadcrumbs?.[0]?.data?.url).toContain("famy://auth/callback#");
    expect(event.request?.url).toContain("lang=ar");
  });

  it("scrubs the mobile sign-in nonce in the callback query", async () => {
    const { scrubRequestUrl, scrubTextWithUrls } = await import("../scrub-core");
    const nonce = "9f".repeat(32);
    const access = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1In0.c2ln";
    const url = `famy://auth/callback?oauth_nonce=${nonce}#access_token=${access}&refresh_token=r`;
    expect(scrubRequestUrl(url)).not.toContain(nonce);
    expect(scrubRequestUrl(url)).not.toContain(access);
    expect(scrubTextWithUrls(`opened ${url}`)).not.toContain(nonce);
  });

  it("scrubs fragment tokens even when the key is percent-encoded", async () => {
    const { scrubRequestUrl, scrubTextWithUrls } = await import("../scrub-core");
    const secret = "v1refreshsecret123";
    expect(scrubRequestUrl(`famy://auth/callback#refresh_t%6Fken=${secret}&x=1`)).not.toContain(secret);
    expect(scrubTextWithUrls(`open FAMY://auth/callback#access_t%6Fken=${secret}`)).not.toContain(secret);
    expect(scrubRequestUrl(`/auth/callback#refresh_t%6Fken=${secret}`)).not.toContain(secret);
  });

  it("drops the attribute values that Sentry copies from the clicked element, such as a name", () => {
    const name = 'مريم "أم علي" أحمد';
    const event = scrubSentryEvent({
      breadcrumbs: [
        { category: "ui.click", message: `button.avatar[type="button"] > svg[aria-label="${name}"] > path` },
        { category: "ui.input", message: `form > input#x[name="${name}"][title="${name}"]` },
        { category: "ui.click", message: `img[alt="${name}"]` },
      ],
      contexts: { trace: { data: { "lcp.element": `div > img[alt="${name}"]` } } },
      spans: [{ description: `svg[aria-label="${name}"]`, data: { "cls.source.1": `a[title="${name}"]` } }],
    } as unknown as Event);
    expect(JSON.stringify(event)).not.toMatch(/مريم|علي|أحمد/);
    expect(event.breadcrumbs?.map((crumb) => crumb.message)).toEqual([
      'button.avatar[type="button"] > svg[aria-label] > path',
      "form > input#x[name][title]",
      "img[alt]",
    ]);
  });

  it("drops a name typed in a search, and the objects written to the console", () => {
    const search = `?select=id&or=${encodeURIComponent("(full_name.ilike.%مريم%)")}`;
    const url = `https://x.supabase.co/rest/v1/profiles${search}`;
    const event = scrubSentryEvent({
      spans: [
        {
          description: `GET ${url}`,
          data: { url, "http.query": `${search}&code=one-time`, "http.fragment": "#access_token=abc" },
        },
      ],
      breadcrumbs: [
        { category: "fetch", data: { url } },
        {
          category: "console",
          message: "save failed [object Object]",
          data: { logger: "console", arguments: ["save failed", { full_name: "مريم" }] },
        },
      ],
    } as unknown as Event);
    expect(decodeURIComponent(JSON.stringify(event))).not.toMatch(/مريم|one-time|access_token=abc/);
    expect(event.breadcrumbs?.[0]?.data?.url).toContain("select=id");
    expect(event.breadcrumbs?.[1]).toMatchObject({
      message: "save failed [object Object]",
      data: { logger: "console" },
    });
  });

  it("cleans app paths in navigation and request breadcrumbs", () => {
    const event = scrubSentryEvent({
      breadcrumbs: [
        { category: "navigation", data: { from: "/login?next=home", to: "/auth/callback?code=one-time&lang=ar" } },
        { category: "navigation", data: { from: "/auth/callback#access_token=abc", to: "/bookings/12" } },
        { category: "fetch", data: { method: "GET", url: "/api/session?state=one-time" } },
      ],
    } as Event);
    expect(JSON.stringify(event)).not.toMatch(/one-time|=abc/);
    expect(event.breadcrumbs?.[0]?.data?.from).toBe("/login?next=home");
    expect(event.breadcrumbs?.[0]?.data?.to).toContain("lang=ar");
    expect(event.breadcrumbs?.[1]?.data?.to).toBe("/bookings/12");
  });

  it("cuts a long run before any pattern runs", () => {
    const run = "%D9%85".repeat(20_000);
    const started = performance.now();
    const event = scrubSentryEvent({
      message: `Request failed ${run}`,
      exception: { values: [{ type: run, value: run }] },
      extra: { nested: [run], "http.query": `?q=${run}` },
      request: { url: `https://famyeg.com/a/${run}?x=1`, query_string: `q=${run}`, headers: { referer: run } },
      transaction: `/a/${run}`,
      breadcrumbs: [{ message: run, data: { to: `/a/${run}` } }],
      spans: [{ description: run, data: { url: `/a/${run}` } }],
    } as unknown as Event);
    expect(performance.now() - started).toBeLessThan(500);
    expect(event.message).toBe("Request failed ...");
    expect(JSON.stringify(event).length).toBeLessThan(2000);
  });

  it("leaves no part of a token, phone, email or id that the cut goes through", () => {
    const secrets = [
      "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ1c2VyIn0.c2lnbmF0dXJl",
      "+201012345678",
      "mona.ali@example.com",
      "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b",
    ];
    for (const secret of secrets) {
      for (let shown = 1; shown <= secret.length; shown++) {
        const before = "x ".repeat(1000).slice(shown + 1) + "/";
        const event = scrubSentryEvent({ message: `${before}${secret} and more text` } as Event);
        expect(event.message).toBe(`${before.trim()}...`);
      }
    }
  });
});
