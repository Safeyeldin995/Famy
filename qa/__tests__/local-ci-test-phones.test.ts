import { describe, expect, it } from "vitest";
import {
  LOCAL_CI_USERS,
  LOCAL_CI_EMULATOR_USERS,
  TEST_PHONE_PREFIX,
  generatedTestPhone,
} from "../local-ci/fixtures.mjs";

const fixturePhones = [...Object.values(LOCAL_CI_USERS), ...Object.values(LOCAL_CI_EMULATOR_USERS)]
  .map((u) => (u as { phone?: string }).phone)
  .filter((p): p is string => Boolean(p));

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

  it("is a valid 11-digit Egyptian mobile with a 1 after the prefix", () => {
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
});
