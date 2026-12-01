import { readFileSync } from "node:fs";
import { execSync } from "node:child_process";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { cairoDateLabel, cairoDateTimeLabel, cairoTimeLabel } from "../cairoTime";

const repoRoot = resolve(__dirname, "../../../..");

/**
 * Date formatting without `timeZone` on purpose. Each entry says why; the count is how
 * many such calls the file may hold. Anything else must use src/lib/format/cairoTime.ts,
 * so a phone abroad never shows a different time than the booking really is in Cairo.
 */
const ALLOWED: Record<string, number> = {
  // A wall-clock HH:MM built as a local Date, not an instant.
  "src/components/admin/CatalogControls.tsx": 1,
  // `...options` already carries timeZone: "Africa/Cairo".
  "src/components/admin/adminPresentation.ts": 2,
  "src/routes/admin.finance.tsx": 2,
  "mobile/src/ui/provider/ProviderBookingCard.tsx": 2,
  // Generic UI calendar: labels calendar days, not instants.
  "src/components/ui/calendar.tsx": 1,
  // Booking day pickers label device-local calendar days; slots map them to Cairo (#802).
  "src/components/booking/BookingWhen.tsx": 4,
  "mobile/src/ui/customer/BookingWhen.tsx": 4,
  "src/lib/booking/bookingLabels.ts": 1,
  // Date-only value parsed at local noon.
  "src/pages/admin.provider.id.tsx": 1,
  // Month names only.
  "mobile/src/ui/customer/CustomerBirthDateField.tsx": 1,
};

function unzonedDateCalls(file: string): number {
  const src = readFileSync(resolve(repoRoot, file), "utf8");
  const re = /(toLocaleDateString|toLocaleTimeString|new Intl\.DateTimeFormat)\(/g;
  let count = 0;
  let match: RegExpExecArray | null;
  while ((match = re.exec(src))) {
    let i = match.index + match[0].length;
    let depth = 1;
    while (i < src.length && depth) {
      if (src[i] === "(") depth++;
      else if (src[i] === ")") depth--;
      i++;
    }
    if (!src.slice(match.index, i).includes("timeZone")) count++;
  }
  return count;
}

describe("Cairo time guard", () => {
  it("formats every instant on Cairo time unless explicitly allowed", () => {
    const files = execSync(
      'git ls-files "src/**/*.ts" "src/**/*.tsx" "mobile/src/**/*.ts" "mobile/src/**/*.tsx"',
      { cwd: repoRoot, encoding: "utf8" },
    )
      .split("\n")
      .filter((f) => f && !/__tests__|\.test\.|\.spec\./.test(f));
    const offenders: string[] = [];
    for (const file of files) {
      const found = unzonedDateCalls(file);
      if (found > (ALLOWED[file] ?? 0)) {
        offenders.push(`${file}: ${found} (allowed ${ALLOWED[file] ?? 0})`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it("shows the Cairo wall time for an instant", () => {
    // 2026-12-04 16:00 UTC is 18:00 in Cairo.
    const instant = "2026-12-04T16:00:00Z";
    expect(cairoTimeLabel(instant, "en-EG")).toMatch(/6:00\s?PM/);
    expect(cairoDateLabel("2026-12-04T22:30:00Z", "en-EG", { day: "numeric" })).toBe("5");
    expect(cairoDateTimeLabel(instant, "en-EG")).toMatch(/Dec 4.*6:00\s?PM/);
  });
});
