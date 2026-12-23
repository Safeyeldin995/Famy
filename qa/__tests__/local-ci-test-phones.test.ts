import { afterEach, describe, expect, it, vi } from "vitest";
import {
  LOCAL_CI_USERS,
  LOCAL_CI_EMULATOR_USERS,
  TEST_PHONE_PREFIX,
  generatedTestPhone,
} from "../local-ci/fixtures.mjs";

const fixturePhones = [...Object.values(LOCAL_CI_USERS), ...Object.values(LOCAL_CI_EMULATOR_USERS)]
  .map((u) => (u as { phone?: string }).phone)
  .filter((p): p is string => Boolean(p));

afterEach(() => vi.unstubAllEnvs());

describe("generated E2E phone numbers", () => {
  it("never equals a seeded fixture number, for any clock or counter", () => {
    // 22 Dec 2026: a clock ending in ...0202 gave the student the English tutor's number.
    const clocks = [
      1_793_000_000_202, 1_793_000_000_101, 1_793_000_000_010, 1_793_000_000_000, 1_793_000_099_999,
    ];
    for (const prefix of Object.values(TEST_PHONE_PREFIX)) {
      for (const now of clocks) {
        for (let counter = 0; counter < 10; counter++) {
          const phone = generatedTestPhone(prefix, counter, now);
          expect(fixturePhones).not.toContain(phone);
          expect(phone).not.toMatch(/^0100000/);
        }
      }
    }
  });

  it("is a valid 11-digit Egyptian mobile with a 1 after the prefix for the first worker", () => {
    for (let ms = 0; ms < 100_000; ms += 997) {
      expect(generatedTestPhone("0100", 9, ms)).toMatch(/^01001\d{6}$/);
    }
  });

  it("gives each generator its own prefix and differs per counter", () => {
    expect(new Set(Object.values(TEST_PHONE_PREFIX)).size).toBe(
      Object.values(TEST_PHONE_PREFIX).length,
    );
    expect(generatedTestPhone("0100", 1, 5)).not.toBe(generatedTestPhone("0100", 2, 5));
  });

  it("refuses a prefix that is not an Egyptian mobile prefix", () => {
    expect(() => generatedTestPhone("0130")).toThrow();
    expect(() => generatedTestPhone("010")).toThrow();
  });

  // 23 Dec 2026: the sweep runs 3 workers, each with its own counter from 1. Two of them made
  // an account in the same millisecond and got the same number (23505 on profiles.phone).
  it("differs between parallel workers in the same millisecond with the same counter", () => {
    const now = 1_793_000_024_071;
    const phones = [0, 1, 2].map((worker) => generatedTestPhone("0100", 1, now, worker));
    expect(new Set(phones).size).toBe(3);
    for (const phone of phones) expect(phone).toMatch(/^0100[1-3]\d{6}$/);
  });

  it("takes the worker from Playwright, and is worker 0 outside it", () => {
    const now = 1_793_000_024_071;
    vi.stubEnv("TEST_PARALLEL_INDEX", "2");
    expect(generatedTestPhone("0100", 1, now)).toBe(generatedTestPhone("0100", 1, now, 2));
    vi.stubEnv("TEST_PARALLEL_INDEX", undefined);
    expect(generatedTestPhone("0100", 1, now)).toBe(generatedTestPhone("0100", 1, now, 0));
  });

  it("stays below the hand-written numbers and refuses a worker that would not", () => {
    for (let worker = 0; worker <= 6; worker++) {
      expect(generatedTestPhone("0100", 9, 99_999, worker) < "01008000000").toBe(true);
    }
    for (const bad of [7, -1, 1.5, Number.NaN]) {
      expect(() => generatedTestPhone("0100", 1, 5, bad)).toThrow(/worker/);
    }
  });
});
