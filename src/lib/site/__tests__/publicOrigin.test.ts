import { describe, expect, it } from "vitest";
import { CANONICAL_SITE_ORIGIN, FAMY_WEB_HOSTS } from "@/lib/site/publicOrigin";
import { publicSiteOrigin } from "@/lib/site/publicOrigin.server";
import { SITE_ORIGIN } from "@/lib/site/seo";

describe("public origin", () => {
  it("uses famyeg.com as canonical and keeps the legacy host", () => {
    expect(CANONICAL_SITE_ORIGIN).toBe("https://famyeg.com");
    expect(SITE_ORIGIN).toBe("https://famyeg.com");
    expect(FAMY_WEB_HOSTS).toEqual(["famyeg.com", "famy-chi.vercel.app"]);
  });

  it("falls back to the canonical origin, never the per-deployment host", () => {
    expect(publicSiteOrigin({ VERCEL_URL: "famy-abc.vercel.app" } as NodeJS.ProcessEnv)).toBe(
      "https://famyeg.com",
    );
  });

  it("honours explicit overrides without a trailing slash", () => {
    expect(
      publicSiteOrigin({ PUBLIC_SITE_URL: "http://localhost:8099/" } as NodeJS.ProcessEnv),
    ).toBe("http://localhost:8099");
    expect(
      publicSiteOrigin({ FAMY_PRODUCTION_APP_ORIGIN: "https://famyeg.com" } as NodeJS.ProcessEnv),
    ).toBe("https://famyeg.com");
  });
});
