/**
 * Rollback notes for 20261231193000_booking_money_admin_hold.sql
 */
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
// @ts-expect-error CI guard module has no types
import { redefinedFunctions } from "../../../../qa/checks/check-contract-coverage.mjs";

describe("booking money admin hold migration", () => {
  it("lists every redefined function for contract coverage", () => {
    const sql = readFileSync("supabase/migrations/20261231193000_booking_money_admin_hold.sql", "utf8");
    const names = redefinedFunctions(sql).sort();
    expect(names).toEqual(
      [
        "admin_record_payment_refund",
        "cancel_booking",
        "credit_customer_wallet_customer_cancelled",
        "provider_review_manual_payment",
      ].sort(),
    );
  });
});