import { describe, expect, it } from "vitest";
import { legacyHostRedirectLocation } from "../legacyHostRedirect";

function req(url: string, method = "GET", headers: Record<string, string> = {}) {
  return { method, url, headers: new Headers(headers) };
}

describe("legacyHostRedirectLocation (#731)", () => {
  it("sends famy-chi pages to famyeg.com with path and query", () => {
    expect(legacyHostRedirectLocation(req("https://famy-chi.vercel.app/online/tutors?track=quran"))).toBe(
      "https://famyeg.com/online/tutors?track=quran",
    );
    expect(legacyHostRedirectLocation(req("https://famy-chi.vercel.app/", "HEAD"))).toBe(
      "https://famyeg.com/",
    );
  });

  it("uses the forwarded host when the function sees an internal URL", () => {
    expect(
      legacyHostRedirectLocation(
        req("http://localhost:3000/help", "GET", { "x-forwarded-host": "famy-chi.vercel.app" }),
      ),
    ).toBe("https://famyeg.com/help");
  });

  it("keeps machine traffic on the old host working", () => {
    for (const path of [
      "/api/mobile/paymob-checkout",
      "/.well-known/assetlinks.json",
      "/_serverFn/abc",
    ]) {
      expect(legacyHostRedirectLocation(req(`https://famy-chi.vercel.app${path}`))).toBeNull();
    }
    expect(legacyHostRedirectLocation(req("https://famy-chi.vercel.app/booking/1", "POST"))).toBeNull();
  });

  it("never redirects famyeg.com or preview deployments", () => {
    expect(legacyHostRedirectLocation(req("https://famyeg.com/help"))).toBeNull();
    expect(legacyHostRedirectLocation(req("https://famy-abc123-team.vercel.app/help"))).toBeNull();
    expect(legacyHostRedirectLocation(req("http://127.0.0.1:8099/help"))).toBeNull();
  });
});
