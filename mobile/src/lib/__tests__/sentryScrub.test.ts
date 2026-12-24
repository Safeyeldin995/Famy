import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { initMobileSentry } from "../sentry";
import { scrubMobileSentryEvent } from "../sentryScrub";

type Crumb = { category?: string; message?: string; data?: Record<string, unknown> };
const sdk = vi.hoisted(() => ({ init: vi.fn() }));
vi.mock("@sentry/react-native", () => ({ init: sdk.init }));

describe("scrubMobileSentryEvent", () => {
  it("redacts exception.values[].value", () => {
    const event = scrubMobileSentryEvent({
      exception: {
        values: [{ type: "Error", value: "auth failed for 01012345678 and user@test.com" }],
      },
    });
    expect(event.exception?.values?.[0]?.value).not.toContain("01012345678");
    expect(event.exception?.values?.[0]?.value).toContain("[redacted]");
  });

  it("redacts structured secret keys in breadcrumb data (same scrub-core as web)", () => {
    const event = scrubMobileSentryEvent({
      breadcrumbs: [
        {
          message: "otp send",
          data: {
            token: "mobile-token",
            otp: "123456",
            phone: "01012345678",
            meta: { api_key: "secret-key", channel: "sms" },
          },
        },
      ],
      contexts: {
        credentials: { password: "pw", authorization: "Bearer abc" },
      },
    });
    const data = event.breadcrumbs?.[0]?.data as Record<string, unknown>;
    expect(data.token).toBe("[redacted]");
    expect(data.otp).toBe("[redacted]");
    expect(data.phone).toBe("[redacted]");
    const meta = data.meta as Record<string, unknown>;
    expect(meta.api_key).toBe("[redacted]");
    expect(meta.channel).toBe("sms");
    const creds = event.contexts?.credentials as Record<string, unknown>;
    expect(creds.password).toBe("[redacted]");
    expect(creds.authorization).toBe("[redacted]");
  });

  it("scrubs request URLs and headers like web scrub-core", () => {
    const event = scrubMobileSentryEvent({
      request: {
        url: "https://app.famy.test/login?phone=01012345678",
        headers: { Authorization: "Bearer mobile" },
      },
    });
    expect(event.request?.url).not.toContain("01012345678");
    expect(event.request?.headers?.Authorization).toBe("[redacted]");
  });

  it("scrubs breadcrumbs, extra, and contexts", () => {
    const event = scrubMobileSentryEvent({
      breadcrumbs: [{ message: "clicked 01099998888", data: { email: "a@b.com" } }],
      extra: { phone: "01012345678" },
      contexts: { session: { note: "call user@test.com" } },
    });
    expect(event.breadcrumbs?.[0]?.message).toContain("[redacted]");
    expect(event.breadcrumbs?.[0]?.data?.email).toBe("[redacted]");
    expect(event.extra?.phone).toBe("[redacted]");
    expect(String(event.contexts?.session?.note)).toContain("[redacted]");
    expect(String(event.contexts?.session?.note)).not.toContain("@");
  });
});

// The native SDK sends a native crash itself, so beforeSend never sees it. It carries the
// breadcrumbs that @sentry/react-native copied to it: only beforeBreadcrumb can clean those.
describe("breadcrumbs copied to the native SDK", () => {
  let options: { beforeBreadcrumb: (crumb: Crumb) => Crumb };
  const toNative = (crumb: Crumb) => options.beforeBreadcrumb(crumb);
  beforeAll(() => {
    vi.stubGlobal("__DEV__", false);
    vi.stubEnv("EXPO_PUBLIC_SENTRY_DSN", "https://key@o1.ingest.de.sentry.io/1");
    initMobileSentry();
    options = sdk.init.mock.calls[0][0];
  });
  afterAll(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it("keeps method, host, path and status of a request, and no query value", () => {
    const id = "3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b";
    const request = {
      method: "GET",
      url: `https://x.supabase.co/rest/v1/family_members?select=full_name&full_name=eq.Mona%20Ali&user_id=eq.${id}`,
      status_code: 500,
    };
    const crumb = toNative({ category: "fetch", data: request });
    expect(crumb).toMatchObject({ category: "fetch", data: { method: "GET", status_code: 500 } });
    expect(crumb.data?.url).toMatch(/^https:\/\/x\.supabase\.co\/rest\/v1\/family_members\?select/);
    expect(JSON.stringify(crumb)).not.toMatch(/Mona|3f2a1b4c/);
    // The SDK reads the same request object again for its span.
    expect(request.url).toContain("Mona");
  });

  it("removes ids and tokens of a private file, in a request and in a console message", () => {
    const url =
      "https://x.supabase.co/storage/v1/object/sign/payment-proofs/3f2a1b4c-5d6e-4f70-8a9b-0c1d2e3f4a5b/receipt-1.jpg?token=opaque-signature";
    const message = `Loading an image from '${url}' failed`;
    const crumbs = [
      toNative({ category: "fetch", data: { url } }),
      toNative({ category: "console", message, data: { arguments: [message], logger: "console" } }),
    ];
    for (const crumb of crumbs) {
      expect(JSON.stringify(crumb)).toContain("/storage/v1/object/sign/payment-proofs/");
      expect(JSON.stringify(crumb)).not.toMatch(/opaque-signature|3f2a1b4c/);
    }
  });

  it("keeps the text of a console message, and drops the objects behind it", () => {
    const row = { details: "Failing row contains (Mona Ali, 12 Nile Street)" };
    const crumb = toNative({
      category: "console",
      message: "PostgrestError: violates check constraint for 01012345678 [object Object]",
      data: { arguments: [row], logger: "console" },
    });
    expect(crumb.message).toBe(
      "PostgrestError: violates check constraint for [redacted] [object Object]",
    );
    expect(crumb.data).toEqual({ logger: "console" });
  });

  it("removes the values of a link without a host", () => {
    const { message } = toNative({
      message: "No route for /auth/callback?oauth_nonce=9f9f9f#access_token=abc&refresh_token=def",
    });
    expect(message).toContain("/auth/callback?oauth_nonce");
    expect(message).not.toMatch(/9f9f9f|abc|def/);
  });

  // The shared email pattern is quadratic on an unbroken run, and this runs on the JS thread.
  it("cuts a long run in the message and in data before any pattern runs", () => {
    const run = "%D9%85".repeat(20_000);
    const started = performance.now();
    const crumb = toNative({
      message: `Request failed ${run}`,
      data: {
        method: "GET",
        status_code: 500,
        url: `https://x.supabase.co/rest/v1/bookings/${run}?select=id`,
        nested: { list: [run] },
      },
    });
    expect(performance.now() - started).toBeLessThan(500);
    expect(crumb.message).toBe("Request failed ...");
    expect(crumb.data).toEqual({
      method: "GET",
      status_code: 500,
      url: "https://x.supabase.co/rest/v1/bookings/...",
      nested: { list: ["..."] },
    });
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
        const text = `${before}${secret} and more text`;
        const { message, data } = toNative({ message: text, data: { note: text } });
        expect([message, data?.note]).toEqual([`${before.trim()}...`, `${before.trim()}...`]);
      }
    }
  });

  it("leaves navigation breadcrumbs as they are", () => {
    const crumb = {
      category: "navigation",
      message: "Navigation to /booking/[id]",
      data: { from: "/home", to: "/booking/[id]" },
    };
    expect(toNative(crumb)).toEqual(crumb);
  });

  it("turns off the iOS breadcrumbs that never pass through JavaScript", () => {
    expect(options).toMatchObject({
      sendDefaultPii: false,
      enableNetworkBreadcrumbs: false,
      enableAutoBreadcrumbTracking: false,
    });
  });
});
