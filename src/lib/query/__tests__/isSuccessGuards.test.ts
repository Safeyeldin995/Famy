import fs from "node:fs";
import path from "node:path";
import { expect, it } from "vitest";

/**
 * `!x.isSuccess` is true again after a failed background refresh, although the data is still
 * there. Screens wait with `hasAnswer()` instead. These few stay strict on purpose.
 */
const STRICT: Record<string, string> = {
  "src/components/provider/ProviderOnboardingFlow.tsx": "copies saved choices into the form once",
  "src/components/booking/ProviderBookingDecision.tsx":
    "a free time is offered only from a fresh read",
  "mobile/src/ui/customer/ProviderBookingDecision.tsx":
    "a free time is offered only from a fresh read",
  "src/components/online/OnlineStudentMatch.tsx": "writes to the profile, only from a fresh read",
  "src/lib/booking/checkoutGates.ts": "booking gate: stale eligibility must not open checkout",
  "src/pages/book.providerId.tsx": "booking gate; the error with retry is shown first",
  "src/pages/admin.bookings.tsx": "picks which query's error to show",
  "src/pages/provider.id.tsx": "null means not in this area; a failed read shows its error",
  "mobile/src/ui/customer/AddressEditor.tsx": "fills the form once from a fresh read",
};

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : files(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

it("no screen waits for isSuccess where an earlier answer is enough", () => {
  const guards = /![\w.]+\.isSuccess\b|\.every\(\(\w+\) => \w+\.isSuccess\b/;
  const found = ["src", "mobile/src"]
    .flatMap(files)
    .filter((file) => guards.test(fs.readFileSync(file, "utf8")))
    .map((file) => file.split(path.sep).join("/"))
    .filter((file) => !(file in STRICT) && file !== "src/lib/query/readPolicy.ts");
  expect(found).toEqual([]);
});
