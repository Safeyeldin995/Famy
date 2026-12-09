import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  asUser,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
} from "./booking-lifecycle.harness";

// Every account needs a verified Egyptian mobile (email, Google and Apple sign-ups too).
// Only the server, after it checked the OTP, can mark a phone verified.

let db: PGlite;
const CUSTOMER_PHONE = "201055554444";
const OTHER_PHONE = "201066667777";

async function profile(id: string) {
  const rows = await queryRows<{
    phone: string | null;
    phone_verified: boolean;
    phone_verified_at: string | null;
  }>(db, `SELECT phone, phone_verified, phone_verified_at FROM public.profiles WHERE id = $1`, [id]);
  return rows[0];
}

async function setContactPhone(id: string, phone: string | null, verified: boolean) {
  await asServiceRole(db, () =>
    db.query(
      `UPDATE public.profiles SET phone = $2, phone_verified = $3, phone_verified_at = NULL WHERE id = $1`,
      [id, phone, verified],
    ),
  );
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe("verified contact phone", () => {
  it("does not let a signed-in user mark their own phone verified", async () => {
    await setContactPhone(IDS.customer, CUSTOMER_PHONE, false);

    await expect(
      asUser(db, IDS.customer, () =>
        db.query(`SELECT public.famy_mark_phone_verified($1::uuid, $2)`, [
          IDS.customer,
          CUSTOMER_PHONE,
        ]),
      ),
    ).rejects.toThrow(/permission denied/i);

    await expect(
      asUser(db, IDS.customer, () =>
        db.query(`UPDATE public.profiles SET phone_verified_at = now() WHERE id = $1`, [
          IDS.customer,
        ]),
      ),
    ).rejects.toThrow(/verification/);

    await expect(
      asUser(db, IDS.customer, () =>
        db.query(`UPDATE public.profiles SET phone_verified = true WHERE id = $1`, [IDS.customer]),
      ),
    ).rejects.toThrow(/verification/);

    const state = await asUser(db, IDS.customer, () =>
      queryRows<{ v: { phone: string; verified: boolean } }>(
        db,
        `SELECT public.my_phone_verification() AS v`,
      ),
    );
    expect(state[0].v).toEqual({ phone: CUSTOMER_PHONE, verified: false });
  });

  it("never lets a client create its own profile row as verified", async () => {
    const fresh = "00000000-0000-0000-0000-0000000009a1";
    await db.exec(`INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${fresh}', '{}')`);
    await db.exec(`DELETE FROM public.profiles WHERE id = '${fresh}'`);
    await asUser(db, fresh, () =>
      db.query(
        `INSERT INTO public.profiles (id, phone, phone_verified, phone_verified_at)
         VALUES ($1, '201088889999', true, now())`,
        [fresh],
      ),
    );
    const row = await profile(fresh);
    expect(row.phone_verified).toBe(false);
    expect(row.phone_verified_at).toBeNull();
  });

  it("refuses a booking by a customer whose phone is not verified", async () => {
    await setContactPhone(IDS.customer, CUSTOMER_PHONE, false);
    await expect(seedLifecycleBooking(db)).rejects.toThrow(/BOOKING_PHONE_UNVERIFIED/);
  });

  it("verifies the phone through the server path, then allows the booking", async () => {
    await setContactPhone(IDS.customer, CUSTOMER_PHONE, false);
    const marked = await asServiceRole(db, () =>
      queryRows<{ v: string }>(db, `SELECT public.famy_mark_phone_verified($1::uuid, $2) AS v`, [
        IDS.customer,
        "+201055554444",
      ]),
    );
    expect(marked[0].v).toBe(CUSTOMER_PHONE);
    const after = await profile(IDS.customer);
    expect(after.phone).toBe(CUSTOMER_PHONE);
    expect(after.phone_verified).toBe(true);
    expect(after.phone_verified_at).not.toBeNull();

    const { bookingId } = await seedLifecycleBooking(db);
    expect(bookingId).toBeTruthy();
  });

  it("keeps a number with its verified owner and releases unverified holders", async () => {
    // The customer holds CUSTOMER_PHONE verified: nobody else can take it.
    await expect(
      asServiceRole(db, () =>
        db.query(`SELECT public.famy_mark_phone_verified($1::uuid, $2)`, [
          IDS.adminUser,
          CUSTOMER_PHONE,
        ]),
      ),
    ).rejects.toThrow(/PHONE_TAKEN/);

    // An unverified holder loses the number to the account that verifies it.
    await setContactPhone(IDS.otherProviderUser, OTHER_PHONE, false);
    await asServiceRole(db, () =>
      db.query(`SELECT public.famy_mark_phone_verified($1::uuid, $2)`, [
        IDS.adminUser,
        OTHER_PHONE,
      ]),
    );
    expect((await profile(IDS.otherProviderUser)).phone).toBeNull();
    expect((await profile(IDS.adminUser)).phone).toBe(OTHER_PHONE);
  });

  it("rejects numbers that are not Egyptian mobiles", async () => {
    await expect(
      asServiceRole(db, () =>
        db.query(`SELECT public.famy_mark_phone_verified($1::uuid, $2)`, [
          IDS.customer,
          "+14155550100",
        ]),
      ),
    ).rejects.toThrow(/INVALID_PHONE/);
  });

  it("refuses a customer payment when the phone is not verified", async () => {
    await setContactPhone(IDS.customer, CUSTOMER_PHONE, true);
    const { bookingId } = await seedLifecycleBooking(db);
    const methods = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.payment_methods WHERE code = 'cash_on_delivery' LIMIT 1`,
    );
    const methodId = methods[0]?.id;
    expect(methodId).toBeTruthy();

    await setContactPhone(IDS.customer, CUSTOMER_PHONE, false);
    await expect(
      asUser(db, IDS.customer, () =>
        db.query(
          `INSERT INTO public.payments (booking_id, customer_id, amount, status, payment_method_id)
           VALUES ($1::uuid, $2::uuid, 100, 'pending', $3::uuid)`,
          [bookingId, IDS.customer, methodId],
        ),
      ),
    ).rejects.toThrow(/PAYMENT_PHONE_UNVERIFIED/);
  });

  it("holds the applicant's own submit until the phone is verified", async () => {
    // As the applicant (auth.uid() = the provider's profile), bypassing RLS to reach the trigger.
    const submitAsApplicant = async () => {
      await db.exec("BEGIN");
      try {
        await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [
          IDS.otherProviderUser,
        ]);
        await db.exec(`SELECT set_config('app.onboarding_status_transition', '1', true)`);
        await db.exec(
          `UPDATE public.providers SET onboarding_status = 'SUBMITTED' WHERE id = '${IDS.otherProvider}'`,
        );
        await db.exec("COMMIT");
      } catch (error) {
        await db.exec("ROLLBACK");
        throw error;
      }
    };
    const toDraft = () =>
      db.exec(`
        BEGIN;
        SELECT set_config('app.onboarding_status_transition', '1', true);
        UPDATE public.providers SET onboarding_status = 'DRAFT' WHERE id = '${IDS.otherProvider}';
        COMMIT;
      `);

    await setContactPhone(IDS.otherProviderUser, null, true);
    await toDraft();
    await expect(submitAsApplicant()).rejects.toThrow(/PROVIDER_PHONE_UNVERIFIED/);

    await setContactPhone(IDS.otherProviderUser, "201077778888", false);
    await expect(submitAsApplicant()).rejects.toThrow(/PROVIDER_PHONE_UNVERIFIED/);

    await setContactPhone(IDS.otherProviderUser, "201077778888", true);
    await submitAsApplicant();
    const rows = await queryRows<{ s: string }>(
      db,
      `SELECT onboarding_status::text AS s FROM public.providers WHERE id = $1`,
      [IDS.otherProvider],
    );
    expect(rows[0].s).toBe("SUBMITTED");
  });
});
