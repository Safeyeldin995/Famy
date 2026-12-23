import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  approveIdentityDocuments,
  approveProviderApplication,
  asUser,
  createProviderLifecycleDb,
  fillOnboardingSections,
  IDS,
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";
import { readMigrationFile } from "./migration-replay.harness";

/**
 * Safety (blocks launch): injections, wound dressing and the home nursing visit are for
 * verified nurses only. A companion keeps daily care, overnight and doctor escort, and may
 * take blood pressure, blood sugar and tablets under daily care.
 */

const MIGRATION = "20261225100000_nurse_only_elder_care.sql";
const ELDER = "00000000-0000-0000-0000-00000000e702";
const VISIT = "elderly-companionship";
const DAILY = "elderly-daily-assistance";
const ESCORT = "elderly-doctor-escort";
const OVERNIGHT = "elderly-overnight-assistance";
const PRICE = {
  companion: { [DAILY]: 150, [ESCORT]: 150, [OVERNIGHT]: 1200, [VISIT]: 150 },
  nurse: { [DAILY]: 300, [ESCORT]: 300, [OVERNIGHT]: 1200, [VISIT]: 300 },
} as Record<"nurse" | "companion", Record<string, number>>;

type CareType = "nurse" | "companion";
let db: PGlite;
let ids: Record<string, string>;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  const rows = await queryRows<{ slug: string; id: string }>(
    db,
    `SELECT slug, id FROM public.services WHERE slug LIKE 'elderly-%'`,
  );
  ids = Object.fromEntries(rows.map((r) => [r.slug, r.id]));
}, 180_000);
afterAll(async () => {
  await db?.close();
});
beforeEach(async () => {
  await db.exec("BEGIN");
});
afterEach(async () => {
  await db.exec("ROLLBACK");
});

/** Runs a statement as the database owner (service role path) without losing the transaction. */
async function trySql(sql: string, params?: unknown[]) {
  await db.exec("SAVEPOINT try_sql");
  try {
    const rows = await queryRows(db, sql, params);
    await db.exec("RELEASE SAVEPOINT try_sql");
    return { ok: true, rows, error: undefined as string | undefined };
  } catch (error) {
    await db.exec("ROLLBACK TO SAVEPOINT try_sql");
    return { ok: false, rows: [], error: error instanceof Error ? error.message : String(error) };
  }
}

/** A trigger off for one statement: rows as they were before this rule existed. */
async function bypassing(table: string, sql: string) {
  await db.exec(`ALTER TABLE public.${table} DISABLE TRIGGER USER`);
  await db.exec(sql);
  await db.exec(`ALTER TABLE public.${table} ENABLE TRIGGER USER`);
}

const setTerms = (care: CareType, skills: string[] = []) =>
  tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.provider_set_elder_care_terms($1::public.provider_care_type, $2::text[])`,
    [care, skills],
  );

const saveServices = (slugs: string[]) =>
  tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.provider_save_onboarding_section('services', $1::jsonb)`,
    [JSON.stringify({ service_ids: slugs.map((s) => ids[s]) })],
  );

async function draft(care: CareType | null, slugs: string[]) {
  await seedDraftProvider(db);
  await db.exec(`
    DELETE FROM public.provider_services WHERE provider_id = '${IDS.provider}';
    UPDATE public.settings SET value = 'true'::jsonb WHERE key = 'elder_care_allow_companions';
    UPDATE public.provider_onboarding_details SET gender = 'female' WHERE provider_id = '${IDS.provider}';
    INSERT INTO public.zone_services (zone_id, service_id)
    SELECT '${IDS.zone}', id FROM public.services WHERE slug LIKE 'elderly-%' ON CONFLICT DO NOTHING;
    INSERT INTO public.family_members (
      id, customer_id, full_name, relationship, date_of_birth, is_active,
      medications, elder_mobility, allergies, medical_notes, clinical_health_consent_at
    ) VALUES ('${ELDER}', '${IDS.customer}', 'Elder Parent', 'mother', DATE '1950-01-01', true,
      'None', 'assisted', 'None', 'None', NOW());
  `);
  if (care) expect((await setTerms(care)).error).toBeUndefined();
  for (const slug of slugs) {
    await db.query(
      `INSERT INTO public.provider_services (provider_id, service_id, status, price_override)
       VALUES ($1, $2, 'pending', $3)`,
      [IDS.provider, ids[slug], PRICE[care ?? "nurse"][slug]],
    );
  }
}

async function uploadNursingDocuments(status: "pending" | "approved") {
  await db.exec(`
    INSERT INTO public.provider_documents (provider_id, type, storage_path, status) VALUES
      ('${IDS.provider}', 'nursing_syndicate_card', '${IDS.provider}/syndicate.jpg', '${status}'),
      ('${IDS.provider}', 'nursing_qualification', '${IDS.provider}/qualification.jpg', '${status}')
  `);
}

async function approved(care: CareType, slugs: string[]) {
  await draft(care, slugs);
  if (care === "nurse") await uploadNursingDocuments("approved");
  await fillOnboardingSections(db, IDS.zone, ids[slugs[0]!]!);
  const submitted = await submitOnboarding(db);
  expect(submitted.errors ?? {}).toEqual({});
  expect(submitted.ok).toBe(true);
  await approveProviderApplication(db);
}

const details = (tasks: string[], extra: Record<string, unknown> = {}) => ({
  caregiver_gender_preference: "any",
  home_presence: "family_present",
  tasks,
  ...extra,
});

function book(slug: string, payload: Record<string, unknown>) {
  const { first } = lifecycleBookingDates();
  const hours = slug === DAILY ? 4 : 2;
  return tryAsUser(
    db,
    IDS.customer,
    `SELECT public.create_booking(
       p_provider_id => $1::uuid, p_service_id => $2::uuid, p_address_id => $3::uuid,
       p_start_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo'),
       p_end_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo') + make_interval(hours => $8::int),
       p_idempotency_key => $5::uuid, p_family_member_id => $6::uuid,
       p_elder_care_details => $7::jsonb
     ) AS result`,
    [
      IDS.provider,
      ids[slug],
      IDS.addressInZone,
      first,
      randomUUID(),
      ELDER,
      JSON.stringify(payload),
      hours,
    ],
  );
}

const bookingId = (res: { rows?: Record<string, unknown>[] }) =>
  (res.rows?.[0]?.result as { booking_id: string }).booking_id;

async function stored(id: string) {
  const [row] = await queryRows<{ needs_nursing: boolean | null; flag: unknown; tasks: unknown }>(
    db,
    `SELECT needs_nursing, elder_care_details->'needs_nursing' AS flag, elder_care_details->'tasks' AS tasks
       FROM public.bookings WHERE id = $1`,
    [id],
  );
  return row;
}

/** Copies a booking to a new row, bypassing create_booking (service role, SQL, future RPCs). */
function copyBooking(id: string, patch: Record<string, unknown>, days = 1) {
  return trySql(
    `INSERT INTO public.bookings
     SELECT (jsonb_populate_record(NULL::public.bookings,
       to_jsonb(b) || jsonb_build_object(
         'id', gen_random_uuid(), 'idempotency_key', gen_random_uuid(), 'request_fingerprint', NULL,
         'start_at', b.start_at + make_interval(days => $3::int),
         'end_at', b.end_at + make_interval(days => $3::int)
       ) || $2::jsonb)).*
       FROM public.bookings b WHERE b.id = $1
     RETURNING id`,
    [id, JSON.stringify(patch), days],
  );
}

async function asServiceRoleClaim(fn: () => Promise<void>) {
  await db.query("SELECT set_config('request.jwt.claim.role', 'service_role', true)");
  await fn();
  await db.query("SELECT set_config('request.jwt.claim.role', '', true)");
}

const serviceStatus = async (slug: string) =>
  (
    await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, ids[slug]],
    )
  )[0]?.status;

describe("injections and wound dressing need a verified nurse", () => {
  for (const task of ["injections", "wound_dressing"]) {
    for (const flag of [false, true, undefined]) {
      it(`companion: ${task} is refused with needs_nursing=${flag}`, async () => {
        await approved("companion", [DAILY]);
        const ok = await book(DAILY, details(["meals"], { needs_nursing: false }));
        expect(ok.error).toBeUndefined();
        const viaRpc = await book(
          DAILY,
          details([task], flag === undefined ? {} : { needs_nursing: flag }),
        );
        expect(viaRpc.ok).toBe(false);
        await asServiceRoleClaim(async () => {
          const direct = await copyBooking(bookingId(ok), {
            elder_care_details: details([task], flag === undefined ? {} : { needs_nursing: flag }),
          });
          expect(direct.error).toMatch(/BOOKING_NURSE_REQUIRED/);
        });
      });
    }

    it(`nurse: ${task} with needs_nursing=false is stored as true`, async () => {
      await approved("nurse", [VISIT]);
      const res = await book(VISIT, details([task, "bp"], { needs_nursing: false }));
      expect(res.error).toBeUndefined();
      expect(await stored(bookingId(res))).toMatchObject({ needs_nursing: true, flag: true });
    });

    it(`nurse: a direct insert with ${task} is stored as true too`, async () => {
      await approved("nurse", [VISIT]);
      const first = await book(VISIT, details(["bp"], { needs_nursing: false }));
      expect(await stored(bookingId(first))).toMatchObject({ needs_nursing: false, flag: false });
      await asServiceRoleClaim(async () => {
        const direct = await copyBooking(bookingId(first), {
          needs_nursing: false,
          elder_care_details: details([task], { needs_nursing: false }),
        });
        expect(direct.error).toBeUndefined();
        expect(await stored(String(direct.rows[0]!.id))).toMatchObject({
          needs_nursing: true,
          flag: true,
        });
      });
    });
  }

  it("refuses injections for a provider whose care type is not set", async () => {
    await approved("nurse", [VISIT]);
    const first = await book(VISIT, details(["bp"]));
    await db.exec(`UPDATE public.providers SET care_type = NULL WHERE id = '${IDS.provider}'`);
    expect((await book(VISIT, details(["injections"]))).ok).toBe(false);
    await asServiceRoleClaim(async () => {
      const direct = await copyBooking(bookingId(first), {
        elder_care_details: details(["injections"]),
      });
      expect(direct.error).toMatch(/BOOKING_NURSE_REQUIRED/);
    });
  });

  it("refuses injections for a nurse whose nursing papers are not approved", async () => {
    await approved("nurse", [VISIT]);
    const first = await book(VISIT, details(["bp"]));
    await bypassing(
      "provider_documents",
      `UPDATE public.provider_documents SET status = 'rejected'
        WHERE provider_id = '${IDS.provider}' AND type = 'nursing_syndicate_card'`,
    );
    await asServiceRoleClaim(async () => {
      const direct = await copyBooking(bookingId(first), {
        elder_care_details: details(["injections"]),
      });
      expect(direct.error).toMatch(/BOOKING_NURSE_REQUIRED/);
    });
  });
});

describe("updates to a booking follow the same rule", () => {
  /** An approved nurse holding a booking, and a second provider who is a companion. */
  async function nurseBookingAndCompanion(tasks: string[]) {
    await approved("nurse", [VISIT, DAILY]);
    const res = await book(VISIT, details(tasks));
    expect(res.error).toBeUndefined();
    await db.exec(`
      INSERT INTO auth.users (id, raw_user_meta_data)
      VALUES ('${IDS.otherProviderUser}', '{"signup_role":"provider","full_name":"Companion Two"}');
    `);
    const [{ id }] = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.providers (profile_id, hourly_rate, onboarding_status, care_type)
       VALUES ($1, 150, 'DRAFT', 'companion') RETURNING id`,
      [IDS.otherProviderUser],
    );
    return { booking: bookingId(res), companion: id! };
  }

  it("a booking with injections cannot move to a companion", async () => {
    const { booking, companion } = await nurseBookingAndCompanion(["injections"]);
    await asServiceRoleClaim(async () => {
      const res = await trySql(`UPDATE public.bookings SET provider_id = $1 WHERE id = $2`, [
        companion,
        booking,
      ]);
      expect(res.error).toMatch(/BOOKING_NURSE_REQUIRED/);
    });
  });

  it("a nursing visit cannot move to a companion, even with no nursing task", async () => {
    const { booking, companion } = await nurseBookingAndCompanion(["bp"]);
    await asServiceRoleClaim(async () => {
      const res = await trySql(`UPDATE public.bookings SET provider_id = $1 WHERE id = $2`, [
        companion,
        booking,
      ]);
      expect(res.error).toMatch(/BOOKING_NURSE_REQUIRED/);
    });
  });

  it("a companion's daily booking cannot become a nursing visit", async () => {
    await approved("companion", [DAILY]);
    const res = await book(DAILY, details(["bp"]));
    expect(res.error).toBeUndefined();
    await asServiceRoleClaim(async () => {
      const moved = await trySql(`UPDATE public.bookings SET service_id = $1 WHERE id = $2`, [
        ids[VISIT],
        bookingId(res),
      ]);
      expect(moved.error).toMatch(/BOOKING_NURSE_REQUIRED/);
    });
  });

  it("injections cannot be added to a companion's booking later", async () => {
    await approved("companion", [DAILY]);
    const id = bookingId(await book(DAILY, details(["bp"])));
    const res = await trySql(
      `UPDATE public.bookings
          SET elder_care_details = jsonb_set(elder_care_details, '{tasks}', '["injections"]') WHERE id = $1`,
      [id],
    );
    expect(res.ok).toBe(false);
    expect(await stored(id)).toMatchObject({ needs_nursing: false, tasks: ["bp"] });
  });

  it("the needs_nursing answer still cannot be edited by hand", async () => {
    await approved("nurse", [VISIT]);
    const id = bookingId(await book(VISIT, details(["injections"])));
    const res = await trySql(`UPDATE public.bookings SET needs_nursing = false WHERE id = $1`, [
      id,
    ]);
    expect(res.error).toMatch(/cannot change/);
  });
});

describe("what companions keep", () => {
  it("bp, sugar, medications and reminders are booked under daily care", async () => {
    await approved("companion", [DAILY]);
    const tasks = ["bp", "sugar", "medications", "medication_reminders", "meals"];
    const res = await book(DAILY, details(tasks, { needs_nursing: false }));
    expect(res.error).toBeUndefined();
    expect(await stored(bookingId(res))).toEqual({ needs_nursing: false, flag: false, tasks });
  });

  it("doctor escort is booked with a companion", async () => {
    await approved("companion", [ESCORT]);
    const res = await book(ESCORT, details(["doctor_escort"]));
    expect(res.error).toBeUndefined();
  });

  it("overnight can be offered and approved", async () => {
    await approved("companion", [OVERNIGHT]);
    expect(await serviceStatus(OVERNIGHT)).toBe("approved");
  });

  it("daily care still refuses injections and wound dressing for a nurse", async () => {
    await approved("nurse", [DAILY]);
    for (const task of ["injections", "wound_dressing", "vitals"]) {
      expect((await book(DAILY, details([task]))).error).toMatch(/Invalid elder care task/);
    }
  });
});

describe("the home nursing visit is for nurses only", () => {
  const search = (slug: string | null) =>
    asUser(db, IDS.customer, () =>
      queryRows<{ id: string; service_slug: string }>(
        db,
        `SELECT id, service_slug FROM public.search_marketplace_providers($1::uuid, $2::uuid)`,
        [slug ? ids[slug] : null, IDS.addressInZone],
      ),
    );

  it("an apply save with a companion refuses the visit and keeps the other services", async () => {
    await draft("companion", []);
    expect((await saveServices([VISIT])).error).toMatch(/ELDER_CARE_NURSE_ONLY_SERVICE/);
    expect((await saveServices([DAILY, OVERNIGHT, ESCORT])).error).toBeUndefined();
    expect(await serviceStatus(VISIT)).toBeUndefined();
  });

  it("an apply save with a nurse, or before the type is chosen, accepts the visit", async () => {
    await draft(null, []);
    expect((await saveServices([VISIT])).error).toBeUndefined();
    expect((await setTerms("nurse")).error).toBeUndefined();
    expect((await saveServices([VISIT, DAILY])).error).toBeUndefined();
  });

  it("an approved companion cannot request the visit", async () => {
    await approved("companion", [DAILY]);
    const request = (slug: string) =>
      tryAsUser(
        db,
        IDS.providerUser,
        `SELECT public.provider_request_service($1::uuid, $2::jsonb)`,
        [ids[slug], JSON.stringify({ price_override: 150 })],
      );
    expect((await request(VISIT)).error).toMatch(/ELDER_CARE_NURSE_ONLY_SERVICE/);
    expect(await serviceStatus(VISIT)).toBeUndefined();
    expect((await request(ESCORT)).error).toBeUndefined();
  });

  it("an admin cannot approve the visit for a companion", async () => {
    await approved("companion", [DAILY]);
    await bypassing(
      "provider_services",
      `INSERT INTO public.provider_services (provider_id, service_id, status, price_override)
       VALUES ('${IDS.provider}', '${ids[VISIT]}', 'pending', 150)`,
    );
    const [{ id }] = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, ids[VISIT]],
    );
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_set_provider_service_status($1, 'approved', NULL)`,
      [id],
    );
    expect(res.error).toMatch(/ELDER_CARE_NURSE_ONLY_SERVICE/);
    const direct = await trySql(
      `UPDATE public.provider_services SET status = 'approved' WHERE id = $1`,
      [id],
    );
    expect(direct.ok).toBe(false);
    // Rejecting it is how the admin clears it.
    const reject = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_set_provider_service_status($1, 'rejected', 'nurses only')`,
      [id],
    );
    expect(reject.error).toBeUndefined();
  });

  it("a companion cannot resume a paused visit", async () => {
    await approved("companion", [DAILY]);
    await bypassing(
      "provider_services",
      `INSERT INTO public.provider_services (provider_id, service_id, status, price_override)
       VALUES ('${IDS.provider}', '${ids[VISIT]}', 'paused', 150)`,
    );
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_service_active($1::uuid, true)`,
      [ids[VISIT]],
    );
    expect(res.error).toMatch(/ELDER_CARE_NURSE_ONLY_SERVICE/);
  });

  it("a leftover approved visit is hidden from every search, listing and booking path", async () => {
    await approved("companion", [DAILY]);
    await bypassing(
      "provider_services",
      `INSERT INTO public.provider_services (provider_id, service_id, status, price_override)
       VALUES ('${IDS.provider}', '${ids[VISIT]}', 'approved', 150)`,
    );
    expect(await search(VISIT)).toEqual([]);
    expect((await search(DAILY)).map((r) => r.id)).toEqual([IDS.provider]);
    expect((await search(null)).map((r) => r.service_slug)).toEqual([DAILY]);

    const guest = await queryRows<{ service_slug: string }>(
      db,
      `SELECT service_slug FROM public.guest_search_marketplace_providers($1::uuid, NULL)`,
      [IDS.zone],
    );
    expect(guest.map((r) => r.service_slug)).toEqual([DAILY]);

    const bookable = await asUser(db, IDS.customer, () =>
      queryRows<{ service_id: string }>(
        db,
        `SELECT service_id FROM public.marketplace_provider_bookable_services($1::uuid, $2::uuid)`,
        [IDS.provider, IDS.addressInZone],
      ),
    );
    expect(bookable.map((r) => r.service_id)).toEqual([ids[DAILY]]);

    const eligibility = await queryRows<{ service_id: string; is_eligible: boolean }>(
      db,
      `SELECT service_id, is_eligible FROM public.marketplace_eligibility_internal($1::uuid, NULL, $2::uuid)`,
      [IDS.provider, IDS.addressInZone],
    );
    expect(Object.fromEntries(eligibility.map((r) => [r.service_id, r.is_eligible]))).toEqual({
      [ids[VISIT]!]: false,
      [ids[DAILY]!]: true,
    });

    expect((await book(VISIT, details(["bp"], { needs_nursing: false }))).ok).toBe(false);
  });

  it("a nurse is still listed and booked under the visit", async () => {
    await approved("nurse", [VISIT]);
    expect((await search(VISIT)).map((r) => r.id)).toEqual([IDS.provider]);
    expect((await book(VISIT, details(["bp"], { needs_nursing: false }))).error).toBeUndefined();
  });
});

describe("a nurse who becomes a companion", () => {
  it("approved: the visit stops being offered, the row and the other services stay", async () => {
    await approved("nurse", [VISIT, OVERNIGHT]);
    const res = await setTerms("companion");
    expect(res.error).toBeUndefined();
    expect(await serviceStatus(VISIT)).toBe("removed");
    expect(await serviceStatus(OVERNIGHT)).toBe("approved");
    const [row] = await queryRows<{ price_override: string }>(
      db,
      `SELECT price_override FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, ids[VISIT]],
    );
    expect(Number(row?.price_override)).toBe(300);
    expect(await setTerms("nurse")).toMatchObject({ ok: true });
    const again = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_request_service($1::uuid, '{"price_override":300}'::jsonb)`,
      [ids[VISIT]],
    );
    expect(again.error).toBeUndefined();
    expect(await serviceStatus(VISIT)).toBe("pending");
  });

  it("is refused while a nursing booking is open, and allowed once it is closed", async () => {
    await approved("nurse", [VISIT, OVERNIGHT]);
    const id = bookingId(await book(VISIT, details(["injections"])));
    expect((await setTerms("companion")).error).toMatch(/ELDER_CARE_OPEN_NURSING_BOOKINGS/);
    const direct = await trySql(
      `UPDATE public.providers SET care_type = 'companion' WHERE id = '${IDS.provider}'`,
    );
    expect(direct.error).toMatch(/ELDER_CARE_OPEN_NURSING_BOOKINGS/);
    expect(await serviceStatus(VISIT)).toBe("approved");
    await bypassing(
      "bookings",
      `UPDATE public.bookings SET status = 'cancelled' WHERE id = '${id}'`,
    );
    expect((await setTerms("companion")).error).toBeUndefined();
  });

  it("draft: the visit blocks submit until it is removed, and comes back with the nurse type", async () => {
    await draft("nurse", [VISIT]);
    await uploadNursingDocuments("pending");
    await fillOnboardingSections(db, IDS.zone, ids[VISIT]!);
    expect((await setTerms("companion")).error).toBeUndefined();
    const blocked = await submitOnboarding(db);
    expect(blocked.ok).toBe(false);
    expect(blocked.errors).toEqual({ elder_care: "elder_care_nurse_only_service" });
    expect(await serviceStatus(VISIT)).toBe("pending");
    await setTerms("nurse");
    expect((await submitOnboarding(db)).ok).toBe(true);
  });

  it("in review: an accepted visit becomes rejected with a reason, so approval cannot carry it", async () => {
    await draft("nurse", [VISIT, OVERNIGHT]);
    await uploadNursingDocuments("approved");
    await fillOnboardingSections(db, IDS.zone, ids[VISIT]!);
    expect((await submitOnboarding(db)).ok).toBe(true);
    await approveIdentityDocuments(db);
    expect(await serviceStatus(VISIT)).toBe("approved");
    expect((await setTerms("companion")).error).toBeUndefined();
    const [row] = await queryRows<{ status: string; rejection_reason: string }>(
      db,
      `SELECT status, rejection_reason FROM public.provider_services WHERE provider_id = $1 AND service_id = $2`,
      [IDS.provider, ids[VISIT]],
    );
    expect(row?.status).toBe("rejected");
    expect(row?.rejection_reason).toMatch(/للممرضين/);
    const approve = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_provider_onboarding_action($1, 'approve', NULL, NULL, NULL)`,
      [IDS.provider],
    );
    expect(approve.error).toBeUndefined();
    expect(await serviceStatus(OVERNIGHT)).toBe("approved");
  });

  it("does not leave the service lifecycle guard open for the provider", async () => {
    await approved("nurse", [VISIT, OVERNIGHT]);
    const res = await tryAsUser(
      db,
      IDS.providerUser,
      `WITH t AS (SELECT public.provider_set_elder_care_terms('companion'::public.provider_care_type, '{}') AS r)
       SELECT r, current_setting('app.provider_service_lifecycle', true) AS open FROM t`,
    );
    expect(res.rows?.[0]?.open ?? "").not.toBe("1");
  });
});

describe("a companion never advertises injections or wound care", () => {
  it("drops the two skills on save and in the public terms", async () => {
    await approved("companion", [DAILY]);
    expect(
      (await setTerms("companion", ["injections", "wounds", "dementia"])).error,
    ).toBeUndefined();
    const skills = async () =>
      (
        await queryRows<{ elder_care_skills: string[] }>(
          db,
          `SELECT elder_care_skills FROM public.elder_care_provider_terms(ARRAY['${IDS.provider}'::uuid])`,
        )
      )[0]?.elder_care_skills;
    expect(await skills()).toEqual(["dementia"]);
    await db.exec(
      `UPDATE public.providers SET elder_care_skills = '{injections,dementia}' WHERE id = '${IDS.provider}'`,
    );
    expect(await skills()).toEqual(["dementia"]);
  });
});

describe("the licensed flag in the public terms", () => {
  const licensed = async () =>
    (
      await queryRows<{ licensed: boolean }>(
        db,
        `SELECT licensed FROM public.elder_care_provider_terms(ARRAY['${IDS.provider}'::uuid])`,
      )
    )[0]?.licensed;

  it("is false for a companion with approved identity documents", async () => {
    await approved("companion", [DAILY]);
    expect(await licensed()).toBe(false);
  });

  it("is true for a verified nurse", async () => {
    await approved("nurse", [VISIT]);
    expect(await licensed()).toBe(true);
  });
});

describe("migration", () => {
  it("retires a visit an approved companion already holds, keeps a nurse's, and can run twice", async () => {
    await approved("companion", [DAILY]);
    await bypassing(
      "provider_services",
      `INSERT INTO public.provider_services (provider_id, service_id, status, price_override)
       VALUES ('${IDS.provider}', '${ids[VISIT]}', 'approved', 150)`,
    );
    await db.exec(readMigrationFile(MIGRATION));
    await db.exec(readMigrationFile(MIGRATION));
    expect(await serviceStatus(VISIT)).toBe("removed");
    expect(await serviceStatus(DAILY)).toBe("approved");
    expect((await book(DAILY, details(["bp"]))).error).toBeUndefined();
  });

  it("leaves a nurse's visit alone", async () => {
    await approved("nurse", [VISIT]);
    await db.exec(readMigrationFile(MIGRATION));
    expect(await serviceStatus(VISIT)).toBe("approved");
  });
});
