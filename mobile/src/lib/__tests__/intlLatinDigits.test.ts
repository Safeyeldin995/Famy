import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Hermes on iOS, from its PlatformIntlApple.mm (the version React Native 0.88.2 ships):
 * "-u-nu-latn" is dropped in every formatter, so ar-EG writes Arabic-Indic digits, and
 * formatToParts cuts the text itself and names the pieces from the letters of the pattern.
 */
const targets: [object, string[]][] = [
  [Intl, ["DateTimeFormat", "NumberFormat"]],
  [Intl.DateTimeFormat.prototype, ["format", "formatToParts"]],
  [Intl.NumberFormat.prototype, ["format"]],
  [Date.prototype, ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]],
  [Number.prototype, ["toLocaleString"]],
];
const real = targets.flatMap(([target, names]) =>
  names.map((name) => ({ target, name, was: Object.getOwnPropertyDescriptor(target, name)! })),
);
const restore = () => real.forEach((p) => Object.defineProperty(p.target, p.name, p.was));

const drop = (locale: unknown) =>
  typeof locale === "string" ? locale.replace(/-u-nu-latn$/, "") : locale;
const LETTER: Record<string, string> = {
  year: "y",
  month: "M",
  day: "d",
  weekday: "E",
  hour: "H",
  minute: "m",
  second: "s",
  dayPeriod: "a",
};
const TYPE = Object.fromEntries(Object.entries(LETTER).map(([type, letter]) => [letter, type]));

function becomeIphone(options: { cldr42?: boolean } = {}) {
  for (const name of ["DateTimeFormat", "NumberFormat"] as const) {
    const Native = Intl[name] as unknown as new (l: unknown, o?: object) => object;
    const Fake = function (locale: unknown, o?: object) {
      const plainDate = !o || !("hour" in o || "weekday" in o);
      // iOS 16.4 to 17 write en-CA dates like en-US.
      const swap =
        options.cldr42 && name === "DateTimeFormat" && drop(locale) === "en-CA" && plainDate;
      const made = new Native(swap ? "en-US" : drop(locale), o);
      if (swap) Object.assign(made, { resolvedOptions: () => ({ locale: "en-CA" }) });
      return made;
    };
    Fake.prototype = Native.prototype;
    Object.defineProperty(Intl, name, { value: Fake, configurable: true, writable: true });
  }
  const nativeParts = Intl.DateTimeFormat.prototype.formatToParts;
  Intl.DateTimeFormat.prototype.formatToParts = function (date) {
    const parts = nativeParts.call(this, date);
    const pattern = parts.map((p) => LETTER[p.type] ?? p.value).join("");
    const result: { type: string; value: string }[] = [];
    let piece = "";
    let n = 0;
    for (const c of parts.map((p) => p.value).join("")) {
      if (/[\p{L}\p{M}\p{N}]/u.test(c)) {
        piece += c;
        continue;
      }
      if (piece) result.push({ type: TYPE[pattern[n++]] ?? "literal", value: piece });
      piece = "";
      result.push({ type: "literal", value: c });
      n++;
    }
    result.push({ type: TYPE[pattern[n]] ?? "literal", value: piece });
    return result as Intl.DateTimeFormatPart[];
  };
  for (const [target, names] of targets.slice(3)) {
    for (const name of names) {
      const native = (target as Record<string, (...a: unknown[]) => string>)[name];
      Object.defineProperty(target, name, {
        value(this: unknown, locale?: unknown, o?: unknown) {
          return native.call(this, drop(locale), o);
        },
        configurable: true,
        writable: true,
      });
    }
  }
}

/** Winter and summer time, both sides of midnight in Cairo, and the two clock changes of 2026. */
const INSTANTS = [
  "2026-12-05T06:00:00Z",
  "2026-12-24T21:59:59Z",
  "2026-12-24T22:00:00Z",
  "2026-07-31T20:59:00Z",
  "2026-07-31T21:00:00Z",
  "2026-04-23T21:59:00Z",
  "2026-04-23T22:00:00Z",
  "2026-10-29T20:30:00Z",
  "2026-10-29T21:30:00Z",
  "2026-10-29T22:30:00Z",
  "2026-12-31T22:00:00Z",
];

/** The shared formatters and Cairo calculations of the app, loaded fresh like a start does. */
async function outputs() {
  vi.resetModules();
  const egp = await import("@shared/format/egp");
  const cairo = await import("@shared/format/cairoTime");
  const labels = await import("@shared/booking/bookingLabels");
  const childAge = await import("@shared/booking/childAgeMonths");
  const reschedule = await import("@shared/booking/rescheduleModel");
  const listWhen = await import("@shared/format/customerBookingListWhen");
  const member = await import("@shared/familyMemberAge");
  const offers = await import("@shared/offers/launchOffers");
  const online = await import("@shared/online/onlineWebCairoTime");
  const packages = await import("@shared/pricing/servicePackages");
  const when = await import("@shared/provider/providerBookingWhen");
  const jobs = await import("@shared/provider/providerJobsList");
  const schedule = await import("@shared/provider/scheduleDate");
  const settlement = await import("@shared/settlement/cairoSettlementWeek");
  const chat = await import("@/ui/chat/formatChatTime");
  const notifications = await import("@/lib/customerNotificationGroups");
  const dates = await import("../../../../src/components/famio/customerDates");

  const shown: unknown[] = [];
  const computed: unknown[] = [];
  for (const language of ["ar", "en"]) {
    const locale = egp.formatLocale(language);
    for (const n of [0, 310, 937, 1234.5, -1234567.25]) {
      shown.push(egp.formatEGP(n, undefined, language), n.toLocaleString(locale));
      shown.push(egp.formatNumber(n, language), egp.formatEGP(n, { perHour: true }, language));
    }
    shown.push(schedule.timeChoiceLabel("20:30", language));
    shown.push(schedule.scheduleDateLabel("2026-12-25", language, true));
    for (const iso of INSTANTS) {
      const date = new Date(iso);
      shown.push(
        labels.bookingSummaryDateTime(date, language),
        labels.bookingWhenValues(date, { start: date, end: date }, locale, true),
        when.formatProviderBookingWhen(iso, language),
        when.providerStepOpensParts(date, language, date),
        listWhen.formatCustomerBookingListWhen(iso, language),
        offers.launchCommissionLastDay(iso, language),
        chat.formatChatMessageTime(iso, language),
        chat.formatChatListTime(iso, language),
        cairo.cairoDateLabel(date, locale, { dateStyle: "medium" }),
        cairo.cairoDateTimeLabel(date, locale),
        notifications.customerNotificationDate(date, language),
        notifications.customerNotificationDate(date, language, true),
      );
    }
  }
  for (const iso of INSTANTS) {
    const date = new Date(iso);
    const day = jobs.cairoBookingDayKey(date);
    computed.push(
      day,
      jobs.cairoTomorrowDayKey(date),
      childAge.cairoCalendarDate(iso),
      reschedule.cairoHourMinute(date),
      member.memberToday(date),
      offers.cairoDateOfInstant(iso),
      online.cairoYmd(date),
      online.cairoDayStartFromYmd(day),
      packages.cairoWallTime(new Date(2026, date.getUTCMonth(), date.getUTCDate()), "18:00"),
      settlement.cairoMidnight(2026, date.getUTCMonth() + 1, date.getUTCDate()),
      labels.deviceTimeDiffersFromCairo(date),
      dates.customerDayKey(date),
      dates.customerYesterdayKey(date),
      new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Cairo" }).format(date),
    );
  }
  return { shown: JSON.stringify(shown), computed: JSON.stringify(computed) };
}

beforeEach(() => vi.resetModules());
afterEach(restore);

describe("on an iPhone, where Hermes ignores -u-nu-latn", () => {
  it("shows every price, date and time exactly as Android does", async () => {
    const android = await outputs();
    expect(android.shown).not.toMatch(/[٠-٩٫٬]/);
    becomeIphone();
    const broken = await outputs();
    expect(broken.shown).toMatch(/[٠-٩]/);
    // The digits were only shown wrong: no Cairo day or hour was computed wrong.
    expect(broken.computed).toBe(android.computed);
    await import("../intlLatinDigits");
    expect(await outputs()).toEqual(android);
  });

  it("keeps the Cairo day keys on iOS 16.4 to 17, which write en-CA like en-US", async () => {
    const android = await outputs();
    becomeIphone({ cldr42: true });
    // The provider jobs and schedule screens split the key at "-": a crash, not a wrong day.
    await expect(outputs()).rejects.toThrow("Invalid time value");
    await import("../intlLatinDigits");
    expect(await outputs()).toEqual(android);
  });

  it("changes digits only: month names, ص and م, commas and direction marks stay", async () => {
    becomeIphone();
    const date = new Date("2026-12-25T06:05:00Z");
    const options = { dateStyle: "full", timeStyle: "short", timeZone: "UTC" } as const;
    const before = date.toLocaleString("ar-EG", options);
    await import("../intlLatinDigits");
    const digits = /[٠-٩0-9]/g;
    const after = date.toLocaleString("ar-EG", options);
    expect(after).not.toMatch(/[٠-٩]/);
    expect(after.replace(digits, "#")).toBe(before.replace(digits, "#"));
    expect(date.toLocaleDateString("ar-EG", { timeZone: "UTC" })).toBe("25\u200f/12\u200f/2026");
  });
});

it("installs nothing where the platform honours the request (Android)", async () => {
  await import("../intlLatinDigits");
  for (const { target, name, was } of real) {
    expect(Object.getOwnPropertyDescriptor(target, name)).toEqual(was);
  }
});

it("loads before the router can import any screen", () => {
  const entry = readFileSync(new URL("../../../index.js", import.meta.url), "utf8");
  const at = entry.indexOf('import "./src/lib/intlLatinDigits"');
  expect(at).toBeGreaterThan(-1);
  expect(at).toBeLessThan(entry.indexOf('import "expo-router/entry"'));
});
