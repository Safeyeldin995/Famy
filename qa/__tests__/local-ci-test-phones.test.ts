import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_CI_USERS,
  LOCAL_CI_EMULATOR_USERS,
  TEST_PHONE_PREFIX,
  testPhoneGenerator,
} from "../local-ci/fixtures.mjs";

const fixturePhones = [...Object.values(LOCAL_CI_USERS), ...Object.values(LOCAL_CI_EMULATOR_USERS)]
  .map((u) => (u as { phone?: string }).phone)
  .filter((p): p is string => Boolean(p));
/** Typed by hand in qa/local-ci/tests and qa/journeys. */
const typedPhones = ["01008887766", "01012345678"];
const prefixes = Object.values(TEST_PHONE_PREFIX);

afterEach(() => vi.unstubAllEnvs());

describe("generated E2E phone numbers", () => {
  it("never repeat in a run: parallel workers, one restarted again and again, 30 minutes", () => {
    const start = 1_793_000_024_071;
    const minutes = (n: number) => start + n * 60_000;
    const seen = new Set<string>();
    let made = 0;
    const take = (phone: string) => {
      made += 1;
      seen.add(phone);
    };
    // Slots 0 and 1 live for the whole run and start in the same millisecond.
    const steady = [0, 1].map((worker) => testPhoneGenerator({ worker, now: start }));
    // Slot 2 fails and restarts with a fresh count every 100 seconds, the period in which the
    // old clock-and-counter number came round, and once only a second after starting.
    const restarts = Array.from({ length: 18 }, (_, i) => start + i * 100_000);
    for (const now of [...restarts, minutes(29), minutes(29) + 1_000]) {
      const next = testPhoneGenerator({ worker: 2, now });
      for (let i = 0; i < 90; i++) take(next(prefixes[i % prefixes.length]));
    }
    for (const next of steady) {
      for (let i = 0; i < 5_000; i++) take(next(prefixes[i % prefixes.length]));
    }
    expect(made).toBeGreaterThan(11_000);
    expect(seen.size).toBe(made);
    for (const phone of [...fixturePhones, ...typedPhones]) expect(seen).not.toContain(phone);
  });

  it("never equal a seeded or hand-written number, whatever the clock and worker", () => {
    const taken = [...fixturePhones, ...typedPhones];
    for (let worker = 0; worker <= 6; worker++) {
      // Start just before the tick that would give each taken number's last six digits.
      for (const phone of taken) {
        const next = testPhoneGenerator({ worker, now: (Number(phone.slice(-6)) + 1_000_000 - 2) * 10 });
        for (const prefix of prefixes) {
          for (let i = 0; i < 5; i++) expect(taken).not.toContain(next(prefix));
        }
      }
      const next = testPhoneGenerator({ worker, now: 9_999_980 });
      for (let i = 0; i < 5; i++) {
        const phone = next("0100");
        expect(phone).toMatch(new RegExp(`^0100${1 + worker}\\d{6}$`));
        expect(phone < "01008000000").toBe(true);
      }
    }
  });

  it("skips a hand-written number inside a worker's range", () => {
    const next = testPhoneGenerator({ worker: 1, now: 3_456_770 });
    expect([next("0101"), next("0101")]).toEqual(["01012345677", "01012345679"]);
  });

  it("take the worker from Playwright, and are worker 0 outside it", () => {
    const now = 1_793_000_024_071;
    vi.stubEnv("TEST_PARALLEL_INDEX", "2");
    expect(testPhoneGenerator({ now })("0100")).toMatch(/^01003/);
    vi.stubEnv("TEST_PARALLEL_INDEX", undefined);
    expect(testPhoneGenerator({ now })("0100")).toMatch(/^01001/);
  });

  it("have their own prefix per caller", () => {
    expect(new Set(prefixes).size).toBe(prefixes.length);
  });

  it("refuse a prefix that is not an Egyptian mobile prefix, and a worker with no range", () => {
    const next = testPhoneGenerator({ worker: 0, now: 5 });
    expect(() => next("0130")).toThrow();
    expect(() => next("010")).toThrow();
    for (const worker of [7, -1, 1.5, Number.NaN]) {
      expect(() => testPhoneGenerator({ worker, now: 5 })).toThrow(/worker/);
    }
  });
});
