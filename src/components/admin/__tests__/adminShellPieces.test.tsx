// @vitest-environment jsdom
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ADMIN_NAV, allAdminNavTabs, findAdminNavLocation } from "../adminNavConfig";
import { AdminConfirmModal } from "../AdminConfirmModal";
import { statusToTone } from "../statusTones";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
afterEach(cleanup);

/** Screens opened from a list, and old links that redirect. */
const OFF_NAV = [
  "/admin/customer/$id",
  "/admin/provider/$id",
  "/admin/provider/$id/statement/print",
  "/admin/price-change/$id",
  "/admin/service-request/$id",
  "/admin/operations",
  "/admin/campaigns",
];

const routeFiles = readdirSync(resolve("src/routes")).filter((f) => /^admin\..*\.tsx$/.test(f));
const routePaths = routeFiles.map(
  (file) =>
    "/" +
    file
      .replace(/\.tsx$/, "")
      .replace(/\.index$/, "")
      .replace(/_\./g, ".")
      .replace(/\./g, "/"),
);

describe("admin navigation", () => {
  it("reaches every admin screen", () => {
    const inNav = new Set(allAdminNavTabs().map((tab) => tab.to));
    expect(routePaths.filter((p) => !inNav.has(p) && !OFF_NAV.includes(p))).toEqual([]);
    expect([...inNav].filter((p) => p !== "/admin" && !routePaths.includes(p))).toEqual([]);
  });

  it("is swept in full by the visual sweep", () => {
    const sweep = readFileSync(resolve("qa/journeys/admin-visual-sweep.spec.ts"), "utf8");
    for (const tab of allAdminNavTabs()) {
      expect(sweep).toContain(`"${tab.to.replace(/^\/admin\/?/, "")}"`);
    }
  });

  it("never gives an item more than five tabs", () => {
    for (const section of ADMIN_NAV.flatMap((g) => g.sections)) {
      expect(section.tabs.length, section.key).toBeLessThanOrEqual(5);
    }
  });

  it("tells the applications list from the provider directory by its view", () => {
    expect(findAdminNavLocation("/admin/providers")?.section.key).toBe("join");
    expect(findAdminNavLocation("/admin/providers", { view: "all" })?.section.key).toBe(
      "providers",
    );
    expect(findAdminNavLocation("/admin/reports/online")?.tab.to).toBe("/admin/reports/online");
  });
});

describe("shared pieces", () => {
  it("shows who, how much and what happens before a money action", () => {
    render(
      <AdminConfirmModal
        open
        title="رد إلى المحفظة"
        money={{ name: "منى أحمد", amount: "310 ج.م", result: "يضاف المبلغ إلى المحفظة" }}
        onConfirm={() => {}}
        onCancel={() => {}}
      />,
    );
    const dialog = screen.getByRole("dialog");
    for (const text of ["منى أحمد", "310 ج.م", "يضاف المبلغ إلى المحفظة"]) {
      expect(dialog.textContent).toContain(text);
    }
  });

  it("maps statuses to the five tones", () => {
    expect(["captured", "pending", "rejected", "refund_due", "cancelled"].map(statusToTone)).toEqual(
      ["ok", "waiting", "problem", "money-due", "neutral"],
    );
  });
});
