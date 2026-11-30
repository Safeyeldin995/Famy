import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsAnon,
  tryAsUser,
} from "./booking-lifecycle.harness";

// 20261130220000_email_one_click_unsubscribe.sql: one-click unsubscribe turns a
// user's notification emails off; only the website (service role) can call it.

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function prefs(userId: string) {
  const rows = await queryRows<{
    booking_email: boolean;
    reminder_email: boolean;
    provider_email: boolean;
    booking_push: boolean;
  }>(
    db,
    `SELECT booking_email, reminder_email, provider_email, booking_push
       FROM public.notification_preferences WHERE user_id = $1`,
    [userId],
  );
  return rows[0] ?? null;
}

describe("email one-click unsubscribe", () => {
  it("turns every notification email off and leaves push alone", async () => {
    const rows = await queryRows<{ ok: boolean }>(
      db,
      `SELECT public.email_unsubscribe_user($1::uuid) AS ok`,
      [IDS.customer],
    );
    expect(rows[0]?.ok).toBe(true);
    expect(await prefs(IDS.customer)).toMatchObject({
      booking_email: false,
      reminder_email: false,
      provider_email: false,
      booking_push: true,
    });

    // Repeating it is harmless.
    const again = await queryRows<{ ok: boolean }>(
      db,
      `SELECT public.email_unsubscribe_user($1::uuid) AS ok`,
      [IDS.customer],
    );
    expect(again[0]?.ok).toBe(true);
  });

  it("returns false for an unknown user", async () => {
    const rows = await queryRows<{ ok: boolean }>(
      db,
      `SELECT public.email_unsubscribe_user('00000000-0000-4000-8000-0000000000ff'::uuid) AS ok`,
    );
    expect(rows[0]?.ok).toBe(false);
  });

  it("cannot be called by guests or signed-in users", async () => {
    const anon = await tryAsAnon(
      db,
      `SELECT public.email_unsubscribe_user('${IDS.provider}'::uuid)`,
    );
    expect(anon.ok).toBe(false);
    const user = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.email_unsubscribe_user('${IDS.provider}'::uuid)`,
    );
    expect(user.ok).toBe(false);
  });
});
