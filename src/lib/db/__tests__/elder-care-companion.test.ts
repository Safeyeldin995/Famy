import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import {
  approveProviderApplication,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  HOURLY_CREATE_BOOKING_SQL,
  IDS,
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";

// #894 section B (server): companion price range and needs_nursing.

let db: PGlite;
let elderServiceId: string;

const ELDER_MEMBER = "00000000-0000-0000-0000-00000000e701";

const ELDER_DETAILS = {
  caregiver_gender_preference: "female",
  tasks: ["bp", "sugar"],
  home_presence: "family_present",
  address_access: { landmark: "بجوار المسجد", floor: "3", has_elevator: true },
};

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("BEGIN");
}, 120_000);

afterEach(async () => {
  await db.exec("ROLLBACK");
});

async function setPrice(price: number): Promise<{ ok: boolean; error?: string }> {
  await db.exec("SAVEPOINT set_price");
  try {
    await db.query(
      `UPDATE public.provider_services SET price_override = $1
        WHERE provider_id = $2 AND service_id = $3`,
      [price, IDS.provider, elderServiceId],
    );
    await db.exec("RELEASE SAVEPOINT set_price");
    return { ok: true };
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT set_price");
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
}

/**
 * Draft provider on an hourly elder service, with care type set. The home nursing visit
 * (elderly-companionship) is for nurses only, so a companion is seeded on daily care.
 */
async function seedElderProvider(careType: "nurse" | "companion") {
  const seed = await seedDraftProvider(db);
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.services WHERE slug = $1 LIMIT 1`,
    [careType === "nurse" ? "elderly-companionship" : "elderly-daily-assistance"],
  );
  elderServiceId = rows[0]!.id;
  await db.exec(`
    UPDATE public.provider_services SET service_id = '${elderServiceId}', status = 'pending', price_override = NULL
     WHERE provider_id = '${IDS.provider}' AND service_id = '${seed.serviceId}';
    INSERT INTO public.zone_services (zone_id, service_id)
    SELECT '${IDS.zone}', '${elderServiceId}' ON CONFLICT DO NOTHING;
    UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${IDS.provider}';
    INSERT INTO public.family_members (
      id, customer_id, full_name, relationship, date_of_birth, is_active,
      medications, elder_mobility, allergies, medical_notes, clinical_health_consent_at
    ) VALUES (
      '${ELDER_MEMBER}', '${IDS.customer}', 'Elder Parent', 'mother', DATE '1950-01-01', true,
      'None', 'assisted', 'None', 'None', NOW()
    ) ON CONFLICT (id) DO NOTHING;
  `);
  // Companions are switched on by a later migration; tests turn them on here.
  await db.exec(
    `UPDATE public.settings SET value = 'true'::jsonb WHERE key = 'elder_care_allow_companions'`,
  );
  await asUser(db, IDS.providerUser, async () => {
    await queryRows(db, `SELECT public.provider_set_elder_care_terms($1::public.provider_care_type, '{}')`, [
      careType,
    ]);
  });
}

async function approveCompanion(price: number) {
  await seedElderProvider("companion");
  await db.exec(`UPDATE public.providers SET hourly_rate = ${price} WHERE id = '${IDS.provider}'`);
  expect((await setPrice(price)).ok).toBe(true);
  await fillOnboardingSections(db, IDS.zone, elderServiceId);
  const submitted = await submitOnboarding(db);
  if (!submitted.ok) throw new Error(`submit failed: ${JSON.stringify(submitted.errors ?? {})}`);
  await approveProviderApplication(db);
}

function bookElder(details: Record<string, unknown>) {
  const { first } = lifecycleBookingDates();
  return tryAsUser(
    db,
    IDS.customer,
    `SELECT public.create_booking(
       p_provider_id => $1::uuid,
       p_service_id => $2::uuid,
       p_address_id => $3::uuid,
       p_start_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo'),
       p_end_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo') + interval '4 hours',
       p_idempotency_key => $5::uuid,
       p_family_member_id => $6::uuid,
       p_elder_care_details => $7::jsonb
     ) AS result`,
    [IDS.provider, elderServiceId, IDS.addressInZone, first, randomUUID(), ELDER_MEMBER, JSON.stringify(details)],
  );
}

async function needsNursingOf(result: { rows?: Record<string, unknown>[] }) {
  const bookingId = (result.rows?.[0]?.result as { booking_id?: string } | undefined)?.booking_id;
  expect(bookingId).toBeTruthy();
  const rows = await queryRows<{ needs_nursing: boolean | null; d: unknown }>(
    db,
    `SELECT needs_nursing, elder_care_details->'needs_nursing' AS d FROM public.bookings WHERE id = $1`,
    [bookingId],
  );
  return rows[0]?.needs_nursing;
}

describe("elder care companion price range (#894 B)", () => {
  it("turns companions on (migration 20261215180000) and stores a 100-200 range by default", async () => {
    const rows = await queryRows<{ key: string; value: unknown }>(
      db,
      `SELECT key, value FROM public.settings
        WHERE key IN ('elder_care_allow_companions', 'elder_care_companion_price_range') ORDER BY key`,
    );
    expect(rows).toEqual([
      { key: "elder_care_allow_companions", value: true },
      { key: "elder_care_companion_price_range", value: { min: 100, max: 200 } },
    ]);
  });

  it("rejects 99 and 201 and accepts 100 and 200 for a companion", async () => {
    await seedElderProvider("companion");
    for (const bad of [99, 201]) {
      const res = await setPrice(bad);
      expect(res.ok).toBe(false);
      expect(res.error).toMatch(/ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=100 max=200/);
    }
    expect((await setPrice(100)).ok).toBe(true);
    expect((await setPrice(200)).ok).toBe(true);
  });

  it("keeps the service range for a nurse", async () => {
    await seedElderProvider("nurse");
    const low = await setPrice(150);
    expect(low.ok).toBe(false);
    expect(low.error).toMatch(/below the minimum/);
    expect((await setPrice(250)).ok).toBe(true);
  });

  it("lets an admin change the range and applies it at once", async () => {
    await seedElderProvider("companion");
    const changed = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.settings SET value = '{"min": 120, "max": 250}'::jsonb
        WHERE key = 'elder_care_companion_price_range' RETURNING key`,
    );
    expect(changed.ok).toBe(true);
    expect(changed.rows).toHaveLength(1);
    const res = await setPrice(110);
    expect(res.error).toMatch(/min=120 max=250/);
    expect((await setPrice(250)).ok).toBe(true);

    const invalid = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.settings SET value = '{"min": 300, "max": 200}'::jsonb
        WHERE key = 'elder_care_companion_price_range'`,
    );
    expect(invalid.ok).toBe(false);

    const equal = await tryAsUser(
      db,
      IDS.adminUser,
      `UPDATE public.settings SET value = '{"min": 200, "max": 200}'::jsonb
        WHERE key = 'elder_care_companion_price_range'`,
    );
    expect(equal.ok).toBe(false);
    expect(equal.error).toMatch(/min < max/);

    const byProvider = await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.settings SET value = '{"min": 1, "max": 9999}'::jsonb
        WHERE key = 'elder_care_companion_price_range' RETURNING key`,
    );
    expect(byProvider.rows ?? []).toHaveLength(0);
  });

  it("lets a companion priced at 150 submit, be approved and be booked", async () => {
    await approveCompanion(150);
    const res = await bookElder({ ...ELDER_DETAILS, needs_nursing: false });
    expect(res.error).toBeUndefined();
    expect(await needsNursingOf(res)).toBe(false);
  });
});

describe("needs_nursing on elder care bookings (#894 B)", () => {
  it("rejects a booking that needs nursing with a companion", async () => {
    await approveCompanion(150);
    const res = await bookElder({ ...ELDER_DETAILS, needs_nursing: true });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/BOOKING_NURSE_REQUIRED/);
  });

  it("rejects a non-boolean needs_nursing", async () => {
    await approveCompanion(150);
    const res = await bookElder({ ...ELDER_DETAILS, needs_nursing: "yes" });
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/Invalid elder care details/);
  });

  it("defaults to false when the client does not send it", async () => {
    await approveCompanion(150);
    const res = await bookElder(ELDER_DETAILS);
    expect(res.error).toBeUndefined();
    expect(await needsNursingOf(res)).toBe(false);
  });

  it("cannot be changed after the booking is created", async () => {
    await approveCompanion(150);
    const res = await bookElder(ELDER_DETAILS);
    const bookingId = (res.rows?.[0]?.result as { booking_id: string }).booking_id;
    await expect(
      db.query(`UPDATE public.bookings SET needs_nursing = true WHERE id = $1`, [bookingId]),
    ).rejects.toThrow(/cannot change/);
  });

  it("leaves non-elder bookings unaffected (NULL)", async () => {
    const seed = await seedDraftProvider(db);
    await fillOnboardingSections(db, IDS.zone, seed.serviceId);
    await submitOnboarding(db);
    await approveProviderApplication(db);
    const booking = await asUser(db, IDS.customer, async () =>
      queryRows<{ result: { booking_id: string } }>(db, HOURLY_CREATE_BOOKING_SQL, [
        IDS.provider,
        seed.serviceId,
        IDS.addressInZone,
        lifecycleBookingDates().first,
        IDS.childMember,
      ]),
    );
    const rows = await queryRows<{ needs_nursing: boolean | null }>(
      db,
      `SELECT needs_nursing FROM public.bookings WHERE id = $1`,
      [booking[0]!.result.booking_id],
    );
    expect(rows[0]?.needs_nursing).toBeNull();
  });
});

describe("care type change keeps the price valid (#894 B)", () => {
  it("blocks an approved companion at 150 from switching to nurse (280-1200)", async () => {
    await approveCompanion(150);
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, '{}')`,
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/ELDER_CARE_TYPE_PRICE_OUT_OF_RANGE: min=280 max=1200/);
    const rows = await queryRows<{ care_type: string }>(
      db,
      `SELECT care_type::text FROM public.providers WHERE id = $1`,
      [IDS.provider],
    );
    expect(rows[0]?.care_type).toBe("companion");
  });

  it("lets a draft provider switch type freely", async () => {
    await seedElderProvider("companion");
    expect((await setPrice(150)).ok).toBe(true);
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_elder_care_terms('nurse'::public.provider_care_type, '{}')`,
    );
    expect(res.ok, res.error).toBe(true);
  });

  it("returns the companion range code on an approved price change request", async () => {
    await approveCompanion(150);
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_request_price_change($1::uuid, 250)`,
      [elderServiceId],
    );
    expect(res.ok).toBe(false);
    expect(res.error).toMatch(/ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=100 max=200/);
  });
});

describe("migration anchors tolerate CRLF bodies (#894)", () => {
  it("patches an unpatched CRLF provider_request_price_change", async () => {
    const [{ def }] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef('public.provider_request_price_change(uuid,numeric)'::regprocedure) AS def`,
    );
    // Rebuild the pre-#894 body (as on production) with CRLF line endings.
    const unpatched = def
      .replaceAll("(public.provider_price_bounds(v_provider.id, p_service_id)).min_price", "v_service.minimum_price")
      .replaceAll("(public.provider_price_bounds(v_provider.id, p_service_id)).max_price", "v_service.maximum_price")
      .replace(/IF public\.provider_is_companion_priced[\s\S]*?END IF;\n\s*(IF v_service)/, "$1");
    expect(unpatched).not.toMatch(/provider_price_bounds|provider_is_companion_priced/);
    await db.exec(unpatched.replace(/\r?\n/g, "\r\n"));

    const migration = readFileSync(
      path.resolve(process.cwd(), "supabase/migrations/20261215120000_894_elder_companion_server.sql"),
      "utf8",
    );
    await db.exec(migration);

    const [{ def: after }] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef('public.provider_request_price_change(uuid,numeric)'::regprocedure) AS def`,
    );
    expect(after).toContain("provider_is_companion_priced(v_provider.id, p_service_id)");
    expect(after).toContain("(public.provider_price_bounds(v_provider.id, p_service_id)).max_price");
    expect(after).not.toMatch(/v_service\.(minimum|maximum)_price/);

    await approveCompanion(150);
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_request_price_change($1::uuid, 250)`,
      [elderServiceId],
    );
    expect(res.error).toMatch(/ELDER_CARE_COMPANION_PRICE_OUT_OF_RANGE: min=100 max=200/);
  });
});
