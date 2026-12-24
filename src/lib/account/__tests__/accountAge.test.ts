import { describe, expect, it } from "vitest";
import { readMigrationFile } from "@/lib/db/__tests__/migration-replay.harness";
import { setupDateOfBirth } from "@/lib/provider/setupHelpers";
import {
  ACCOUNT_MIN_AGE_YEARS,
  accountAgeAllowed,
  isAccountAgeError,
} from "@/lib/account/accountAge";

const TODAY = "2026-12-24";

describe("the age to hold an account", () => {
  it("is 18, from the birthday itself", () => {
    expect(ACCOUNT_MIN_AGE_YEARS).toBe(18);
    expect(accountAgeAllowed("2008-12-24", TODAY)).toBe(true);
    expect(accountAgeAllowed("2008-12-25", TODAY)).toBe(false);
    expect(accountAgeAllowed("2011-01-01", TODAY)).toBe(false);
    expect(accountAgeAllowed("1986-05-01", TODAY)).toBe(true);
  });

  it("refuses a date that is not a birth date", () => {
    for (const value of [null, undefined, "", "2027-01-01", "2008-02-31", "18"]) {
      expect(accountAgeAllowed(value, TODAY)).toBe(false);
    }
  });

  it("is the same number in the database", () => {
    const sql = readMigrationFile("20261227120000_account_min_age_18.sql");
    const body = sql.match(/account_min_age_years\(\)[\s\S]*?AS \$\$ SELECT (\d+) \$\$/);
    expect(Number(body?.[1])).toBe(ACCOUNT_MIN_AGE_YEARS);
  });

  it("is the same number when a provider applies", () => {
    const today = new Date(2026, 11, 24);
    expect(setupDateOfBirth("2008", "12", "24", today)).toBe("2008-12-24");
    expect(setupDateOfBirth("2008", "12", "25", today)).toBeNull();
  });

  it("recognises the database's answer", () => {
    expect(isAccountAgeError({ message: "ACCOUNT_AGE_MINIMUM: Famy accounts are for…" })).toBe(
      true,
    );
    expect(isAccountAgeError({ message: "PROFILE_BIRTH_DATE_LOCKED: …" })).toBe(false);
    expect(isAccountAgeError(null)).toBe(false);
  });
});
