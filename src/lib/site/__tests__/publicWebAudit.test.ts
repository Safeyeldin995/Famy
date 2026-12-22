import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { PUBLIC_STATIC_SITEMAP_PATHS } from "../publicPaths";
import { SITE_ORIGIN } from "../seo";

const publicDir = resolve(import.meta.dirname, "../../../../public");
const sitemap = readFileSync(resolve(publicDir, "sitemap.xml"), "utf8");
const robots = readFileSync(resolve(publicDir, "robots.txt"), "utf8");

function sitemapLocs(xml: string): string[] {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => new URL(m[1]).pathname);
}

describe("public website crawl files", () => {
  it("lists only allowlisted static pages in sitemap.xml", () => {
    const paths = [...new Set(sitemapLocs(sitemap))];
    expect(paths).toEqual([...PUBLIC_STATIC_SITEMAP_PATHS]);
    for (const path of paths) {
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}${path}</loc>`);
      expect(sitemap).toContain(`<loc>${SITE_ORIGIN}${path}?lang=en</loc>`);
      expect(sitemap).toContain(
        `<xhtml:link rel="alternate" hreflang="en" href="${SITE_ORIGIN}${path}?lang=en"/>`,
      );
    }
  });

  it("does not list gated /join in sitemap.xml", () => {
    expect(sitemap).not.toContain("/join");
  });

  it("allows each sitemap path in robots.txt, in both languages", () => {
    for (const path of PUBLIC_STATIC_SITEMAP_PATHS) {
      expect(isAllowed(path, "Googlebot"), path).toBe(true);
      expect(isAllowed(`${path}?lang=en`, "Googlebot"), path).toBe(true);
    }
  });
});

const PUBLIC_PATHS = [
  ...PUBLIC_STATIC_SITEMAP_PATHS,
  ...PUBLIC_STATIC_SITEMAP_PATHS.map((path) => `${path}?lang=en`),
  "/online/tutors/0b6c1f9e",
  "/online/tutors/0b6c1f9e?lang=en",
  "/provider/0b6c1f9e",
  "/p/0b6c1f9e",
  "/assets/index.js",
  "/og-image.jpg",
  "/favicon.ico",
  "/email/famy-wordmark.png",
  "/robots.txt",
  "/sitemap.xml",
];

const PRIVATE_PATHS = [
  "/account",
  "/account/students",
  "/addresses",
  "/addresses/new",
  "/admin",
  "/admin/finance",
  "/api/session/token",
  "/app",
  "/auth/callback",
  "/auth/signup",
  "/book/0b6c1f9e",
  "/booking/0b6c1f9e",
  "/bookings",
  "/category/0b6c1f9e",
  "/content/about",
  "/family-members",
  "/family-members/new",
  "/favorites",
  "/home",
  "/login",
  "/messages",
  "/messages/0b6c1f9e",
  "/notification-preferences",
  "/notifications",
  "/onboarding",
  "/online/auth/callback",
  "/online/complete-profile",
  "/online/forgot-password",
  "/online/forgot-phone",
  "/online/lessons",
  "/online/lessons/0b6c1f9e/room",
  "/online/login",
  "/online/otp",
  "/online/provider/requests",
  "/online/reset-password",
  "/online/set-password",
  "/online/signup",
  "/online/students",
  "/online/students/me",
  "/online/wallet",
  "/open-in-app",
  "/otp",
  "/parent-guardian/flag",
  "/pay/fees-return",
  "/preview",
  "/pro",
  "/pro/bookings",
  "/profile",
  "/promo-codes",
  "/search",
  "/setup",
  "/staff",
];

type Rule = { allow: boolean; prefix: string };

/** Rules of the group naming this agent, else the `*` group. */
function rulesFor(agent: string): Rule[] {
  const groups: { agents: string[]; rules: Rule[] }[] = [];
  let previousWasAgent = false;
  for (const line of robots.split("\n")) {
    const match = /^(User-agent|Allow|Disallow):\s*(\S+)/i.exec(line.trim());
    if (!match) continue;
    const [, field, value] = match;
    const isAgent = field.toLowerCase() === "user-agent";
    if (isAgent) {
      if (!previousWasAgent) groups.push({ agents: [], rules: [] });
      groups.at(-1)?.agents.push(value.toLowerCase());
    } else {
      groups.at(-1)?.rules.push({ allow: field.toLowerCase() === "allow", prefix: value });
    }
    previousWasAgent = isAgent;
  }
  const named = groups.find((group) => group.agents.includes(agent.toLowerCase()));
  return (named ?? groups.find((group) => group.agents.includes("*")))?.rules ?? [];
}

/** Standard matching: plain prefixes, longest match wins, Allow wins ties. */
function isAllowed(path: string, agent: string): boolean {
  const [best] = rulesFor(agent)
    .filter((rule) => path.startsWith(rule.prefix))
    .sort((a, b) => b.prefix.length - a.prefix.length || Number(b.allow) - Number(a.allow));
  return best?.allow ?? true;
}

/** Older parsers take the first matching line instead. */
function isAllowedFirstMatch(path: string, agent: string): boolean {
  return rulesFor(agent).find((rule) => path.startsWith(rule.prefix))?.allow ?? true;
}

describe.each(["Googlebot", "facebookexternalhit", "Facebot"])("robots.txt for %s", (agent) => {
  it.each(PUBLIC_PATHS)("allows %s", (path) => {
    expect(isAllowed(path, agent)).toBe(true);
    expect(isAllowedFirstMatch(path, agent)).toBe(true);
  });

  it.each(PRIVATE_PATHS)("disallows %s", (path) => {
    expect(isAllowed(path, agent)).toBe(false);
    expect(isAllowedFirstMatch(path, agent)).toBe(false);
  });
});

describe("robots.txt form", () => {
  it("uses only plain prefix rules that every crawler understands", () => {
    expect(robots).not.toMatch(/[$*]\S|\S[$*]|\$/);
    expect(robots).not.toMatch(/^Disallow:\s*\/\s*$/m);
    expect(robots.match(/^User-agent:.*$/gm)).toEqual(["User-agent: *"]);
    expect(robots).toContain(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`);
  });
});
