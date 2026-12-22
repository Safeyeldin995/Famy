/**
 * Every admin screen at 1440, 1024 and 390, in Arabic and English, with a long
 * name and large amounts in the data. A screen fails when it scrolls sideways,
 * cuts text off, shows a translation key or Arabic-Indic digits, logs a console
 * error, or has a serious or critical accessibility violation (axe).
 *
 * Screenshots go to qa/report/journeys-screens/admin-sweep/ (CI artifact).
 * ADMIN_SWEEP_SHOTS_ONLY=1 takes them without checking (for "before" pictures).
 */
import fs from "node:fs";
import path from "node:path";
import AxeBuilder from "@axe-core/playwright";
import {
  test, expect, db, seed, newProviderAccount, submitInHomeAndTeachingApplication, SCREENSHOT_DIR,
} from "./fixtures";
import { newCustomerAccount, creditWallet } from "./payments-helpers";
import {
  openAdmin, settle, layoutProblems, cleanupStack, seedProviderRequests,
  seedUgcReport, seedLessonIssue, seedExpiringDocument, LONG_NAME_SUFFIX,
} from "./admin-helpers";

const SHOTS_ONLY = process.env.ADMIN_SWEEP_SHOTS_ONLY === "1";

const PAGES = [
  "",
  "providers",
  "providers?view=all",
  "service-requests",
  "price-change-requests",
  "documents-expiring",
  "payments",
  "cases",
  "online-lesson-issues",
  "reports-ugc",
  "bookings",
  "customers",
  "student-links",
  "finance",
  "reports",
  "reports/online",
  "performance",
  "wallets",
  "area-requests",
  "tutor-demand",
  "notifications",
  "promo-codes",
  "settings",
  "services",
  "zones",
  "payment-methods",
  "cancellation-reasons",
  "monitoring",
  "audit-log",
];

const undo = cleanupStack();
/** Detail screens, which need a row to open. Filled in beforeAll. */
const details: Record<string, string> = {};

test.beforeAll(async () => {
  test.setTimeout(180_000);
  const rename = async (userId: string, name: string) => {
    const { error } = await db.from("profiles").update({ full_name: name }).eq("id", userId);
    if (error) throw error;
  };
  const provider = await newProviderAccount("sweep");
  provider.fullName = `${provider.fullName} ${LONG_NAME_SUFFIX}`;
  await rename(provider.userId, provider.fullName);
  const application = await submitInHomeAndTeachingApplication(provider);
  const customer = await newCustomerAccount("sweep");
  await rename(customer.userId, `${customer.fullName} ${LONG_NAME_SUFFIX}`);
  await creditWallet(customer.userId, 98765);
  const requests = await seedProviderRequests("sweep-requests");
  await seedUgcReport(undo);
  await seedLessonIssue(undo);
  await seedExpiringDocument(undo);
  Object.assign(details, {
    "provider-detail": `provider/${application.providerId}`,
    "provider-statement": `provider/${seed.providerId}/statement/print?from=2026-01-01&to=2026-12-31`,
    "customer-detail": `customer/${customer.userId}`,
    "service-request-detail": `service-request/${requests.serviceRequestId}`,
    "price-change-detail": `price-change/${requests.priceChangeId}?kind=in_person`,
  });
});

test.afterAll(() => undo.run());

for (const lang of ["ar", "en"] as const) {
  for (const width of [1440, 1024, 390]) {
    test(`every admin screen at ${width}px in ${lang}`, async ({ browser }) => {
      test.setTimeout(600_000);
      const dir = path.join(SCREENSHOT_DIR, "admin-sweep", `${lang}-${width}`);
      fs.mkdirSync(dir, { recursive: true });
      const { context, page, errors } = await openAdmin(browser, { lang, width });
      const screens = [
        ...PAGES.map((p) => [p.replace(/[^a-z0-9]+/gi, "-") || "today", p]),
        ...Object.entries(details),
      ];
      const failures: string[] = [];
      let logged = 0;
      for (const [name, route] of screens) {
        await page.goto(route ? `/admin/${route}` : "/admin");
        try {
          await settle(page);
        } catch (error) {
          failures.push(`${name}: did not finish loading (${String(error).split("\n")[0]})`);
        }
        await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage: true });
        if (SHOTS_ONLY) continue;
        const problems = await layoutProblems(page);
        const axe = await new AxeBuilder({ page }).analyze();
        for (const v of axe.violations) {
          if (v.impact !== "serious" && v.impact !== "critical") continue;
          problems.push(`axe ${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
        }
        const { console: consoleErrors, network } = errors.readErrors();
        const all = [...consoleErrors, ...network];
        problems.push(...all.slice(logged).map((e) => `console: ${e.slice(0, 200)}`));
        logged = all.length;
        failures.push(...problems.map((p) => `${name}: ${p}`));
      }
      await context.close();
      expect(failures, failures.join("\n")).toEqual([]);
    });
  }
}
