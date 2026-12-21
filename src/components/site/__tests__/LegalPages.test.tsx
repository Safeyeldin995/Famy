import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LegalPage } from "../LegalPage";
import {
  DATA_DELETION_DOC,
  LEGAL_DOCS,
  LEGAL_EMAIL_AR,
  LEGAL_HEAD,
  LEGAL_TBD_AR,
  PRIVACY_DOC,
  TERMS_DOC,
} from "@/lib/site/legalContent";
import { isWebSurfacePathAllowed } from "@/lib/web/webSurface";

// A guest: no session, no data loading. The layout is stubbed so only the page content is checked.
vi.mock("@/components/site/SiteLayout", () => ({
  SiteLayout: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
  SiteSection: ({ children }: { children: React.ReactNode }) => <section>{children}</section>,
}));

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children, to }: { children: React.ReactNode; to: string }) => (
      <a href={to}>{children}</a>
    ),
  };
});

const pages = [
  { key: "privacy", path: "/privacy", doc: PRIVACY_DOC },
  { key: "terms", path: "/terms", doc: TERMS_DOC },
  { key: "data-deletion", path: "/data-deletion", doc: DATA_DELETION_DOC },
] as const;

afterEach(cleanup);

describe("public legal pages", () => {
  for (const { key, path, doc } of pages) {
    it(`${path} renders Arabic first, then English, with titles and an update date`, () => {
      const { container } = render(
        <LegalPage id={key} ar={doc.ar} en={doc.en} deleteAccountLink={key === "data-deletion"} />,
      );
      expect(screen.getByRole("heading", { level: 1, name: doc.ar.title })).toBeTruthy();
      expect(screen.getByRole("heading", { level: 2, name: doc.en.title })).toBeTruthy();
      expect(screen.getAllByText(doc.ar.updated).length).toBeGreaterThan(0);
      expect(screen.getAllByText(doc.en.updated).length).toBeGreaterThan(0);

      const articles = container.querySelectorAll("article");
      expect(articles).toHaveLength(2);
      expect(articles[0].getAttribute("lang")).toBe("ar");
      expect(articles[0].getAttribute("dir")).toBe("rtl");
      expect(articles[1].getAttribute("lang")).toBe("en");
      expect(articles[1].getAttribute("dir")).toBe("ltr");
    });

    it(`${path} is public on the web and has head copy in both languages`, () => {
      expect(isWebSurfacePathAllowed(path, {}, { customerEmailAuthEnabled: false })).toBe(true);
      expect(LEGAL_HEAD[key].ar.title).toContain("فامي");
      expect(LEGAL_HEAD[key].en.title).toContain("Famy");
      expect(LEGAL_DOCS[key]).toBe(doc);
    });
  }

  it("data deletion links on to the account deletion flow", () => {
    render(
      <LegalPage
        id="data-deletion"
        ar={DATA_DELETION_DOC.ar}
        en={DATA_DELETION_DOC.en}
        deleteAccountLink
      />,
    );
    expect(
      screen.getAllByRole("link").filter((a) => a.getAttribute("href") === "/account/delete"),
    ).toHaveLength(2);
  });

  it("keeps the Product Owner placeholders instead of invented company details", () => {
    const text = JSON.stringify([PRIVACY_DOC, TERMS_DOC, DATA_DELETION_DOC]);
    expect(text).toContain(LEGAL_TBD_AR);
    expect(text).toContain(LEGAL_EMAIL_AR);
  });

  it("has no Arabic diacritics in the Arabic copy", () => {
    const arabic = JSON.stringify(pages.map((p) => p.doc.ar));
    expect(arabic).not.toMatch(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/);
  });
});
