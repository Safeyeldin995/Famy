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
  IDS,
  lifecycleBookingDates,
  queryRows,
  seedDraftProvider,
  submitOnboarding,
  tryAsUser,
} from "./provider-lifecycle.harness";

// Babysitting with several children, the sitter's extra-child price and age
// groups, the parent's answers, and who may read the children's health notes.
// The lifecycle seed gives the sitter max 2 children and the preschool and
// school_age groups; the seeded child was born 2020-06-01.

const SIBLING = "00000000-0000-0000-0000-00000000b611"; // preschool
const THIRD = "00000000-0000-0000-0000-00000000b612"; // preschool
const BABY = "00000000-0000-0000-0000-00000000b613"; // under one year
const STRANGER_CHILD = "00000000-0000-0000-0000-00000000b614";
const OTHER_CUSTOMER = "00000000-0000-0000-0000-00000000b001";

let db: PGlite;
let serviceId: string;

beforeAll(async () => {
  db = await createProviderLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

beforeEach(async () => {
  await db.exec("BEGIN");
  const seed = await seedDraftProvider(db);
  serviceId = seed.serviceId;
  await fillOnboardingSections(db, IDS.zone, seed.serviceId);
  await submitOnboarding(db);
  await approveProviderApplication(db);
  const { first } = lifecycleBookingDates();
  const babyBirth = new Date(`${first}T00:00:00Z`);
  babyBirth.setUTCMonth(babyBirth.getUTCMonth() - 6);
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${OTHER_CUSTOMER}', '{"full_name":"Other Customer"}')
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.family_members
      (id, customer_id, full_name, relationship, date_of_birth, is_active, allergies, medical_notes,
       emergency_contact_name, emergency_contact_phone)
    VALUES
      ('${SIBLING}', '${IDS.customer}', 'Sibling', 'son', DATE '2022-03-01', true, 'Peanuts', 'Asthma',
       'Grandma', '+201011112233'),
      ('${THIRD}', '${IDS.customer}', 'Third', 'son', DATE '2022-09-01', true, NULL, NULL, NULL, NULL),
      ('${BABY}', '${IDS.customer}', 'Baby', 'daughter', DATE '${babyBirth.toISOString().slice(0, 10)}', true, NULL, NULL, NULL, NULL),
      ('${STRANGER_CHILD}', '${OTHER_CUSTOMER}', 'Not yours', 'son', DATE '2021-01-01', true, NULL, NULL, NULL, NULL)
    ON CONFLICT (id) DO NOTHING;
    UPDATE public.providers SET babysitting_extra_child_price = 50 WHERE id = '${IDS.provider}';
  `);
}, 120_000);

afterEach(async () => {
  await db.exec("ROLLBACK");
});

const BOOK_SQL = `
  SELECT public.create_booking(
    p_provider_id => $1::uuid,
    p_service_id => $2::uuid,
    p_address_id => $3::uuid,
    p_start_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo'),
    p_end_at => (($4::date + time '10:00') AT TIME ZONE 'Africa/Cairo') + interval '2 hours',
    p_idempotency_key => $5::uuid,
    p_supervision_mode => 'adult_present',
    p_children => $6::uuid[],
    p_babysitting_details => $7::jsonb
  ) AS result
`;

function book(children: string[], details: unknown = null, key: string = randomUUID()) {
  const { first } = lifecycleBookingDates();
  return tryAsUser(db, IDS.customer, BOOK_SQL, [
    IDS.provider,
    serviceId,
    IDS.addressInZone,
    first,
    key,
    `{${children.join(",")}}`,
    details === null ? null : JSON.stringify(details),
  ]);
}

async function bookOk(children: string[], details: unknown = null) {
  const rows = await asUser(db, IDS.customer, async () => {
    const { first } = lifecycleBookingDates();
    return queryRows<{ result: { booking_id: string } }>(db, BOOK_SQL, [
      IDS.provider,
      serviceId,
      IDS.addressInZone,
      first,
      randomUUID(),
      `{${children.join(",")}}`,
      details === null ? null : JSON.stringify(details),
    ]);
  });
  const id = rows[0]?.result?.booking_id;
  if (!id) throw new Error("booking not created");
  return id;
}

async function booking(id: string) {
  const rows = await queryRows<{
    child_count: number;
    extra_child_price_per_hour: string;
    price_subtotal: string;
    price_total: string;
    price_vat: string;
    family_member_id: string;
    babysitting_details: Record<string, unknown> | null;
  }>(
    db,
    `SELECT child_count, extra_child_price_per_hour::text, price_subtotal::text, price_total::text,
            price_vat::text, family_member_id, babysitting_details
       FROM public.bookings WHERE id = $1`,
    [id],
  );
  return rows[0]!;
}

describe("babysitting: several children are priced on the server", () => {
  it("charges the base price for one child", async () => {
    const b = await booking(await bookOk([IDS.childMember]));
    expect(b.child_count).toBe(1);
    // 150/h × 2h
    expect(Number(b.price_subtotal)).toBe(300);
  });

  it("adds the sitter's extra price per extra child per hour", async () => {
    const id = await bookOk([IDS.childMember, SIBLING]);
    const b = await booking(id);
    expect(b.child_count).toBe(2);
    expect(Number(b.extra_child_price_per_hour)).toBe(50);
    // 150 × 2h + 50 × 1 extra child × 2h
    expect(Number(b.price_subtotal)).toBe(400);
    expect(Number(b.price_vat)).toBe(Math.round(400 * 0.14));
    expect(b.family_member_id).toBe(IDS.childMember);
  });

  it("keeps the price the sitter had at booking time", async () => {
    const id = await bookOk([IDS.childMember, SIBLING]);
    await db.exec(
      `UPDATE public.providers SET babysitting_extra_child_price = 90 WHERE id = '${IDS.provider}'`,
    );
    expect(Number((await booking(id)).price_subtotal)).toBe(400);
  });

  it("refuses more children than the sitter takes", async () => {
    const res = await book([IDS.childMember, SIBLING, THIRD]);
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/BOOKING_TOO_MANY_CHILDREN/);
  });

  it("allows three children when the sitter takes three, priced for two extra", async () => {
    await db.exec(
      `SELECT set_config('app.max_children_declaration', '1', true);
       UPDATE public.providers SET max_children_per_booking = 3 WHERE id = '${IDS.provider}';`,
    );
    const b = await booking(await bookOk([IDS.childMember, SIBLING, THIRD]));
    expect(b.child_count).toBe(3);
    // 300 + 50 × 2 × 2h
    expect(Number(b.price_subtotal)).toBe(500);
  });

  it("refuses a child whose age group the sitter does not take", async () => {
    const res = await book([IDS.childMember, BABY]);
    expect(res.ok).toBe(false);
    expect(String(res.error)).toMatch(/BOOKING_CHILD_AGE_NOT_ACCEPTED/);
  });

  it("refuses someone else's child and a repeated child", async () => {
    const other = await book([IDS.childMember, STRANGER_CHILD]);
    expect(other.ok).toBe(false);
    expect(String(other.error)).toMatch(/BOOKING_UNAUTHORIZED/);
    const twice = await book([IDS.childMember, IDS.childMember]);
    expect(twice.ok).toBe(false);
    expect(String(twice.error)).toMatch(/BOOKING_INVALID_BOOKING_REQUEST/);
  });

  it("stores the parent's answers and a summary without names", async () => {
    const id = await bookOk([IDS.childMember, SIBLING], {
      tasks: ["food", "sleep", "food"],
      home_presence: "family_present",
      pets: ["cats"],
      special_needs: [{ family_member_id: SIBLING, note: "Needs a quiet room" }],
    });
    const b = await booking(id);
    expect(b.babysitting_details).toMatchObject({
      tasks: ["food", "sleep"],
      home_presence: "family_present",
      pets: ["cats"],
    });
    const children = (b.babysitting_details?.children ?? []) as Array<Record<string, unknown>>;
    expect(children).toHaveLength(2);
    expect(children[1]).toMatchObject({ position: 2, special_needs: true, age_group: "preschool" });
    expect(JSON.stringify(b.babysitting_details)).not.toMatch(/Sibling|quiet room|Peanuts/);
  });

  it("refuses unknown answers and «لأ» together with a pet", async () => {
    const bad = await book([IDS.childMember], { tasks: ["cleaning"] });
    expect(bad.ok).toBe(false);
    const pets = await book([IDS.childMember], { pets: ["none", "dogs"] });
    expect(pets.ok).toBe(false);
    const needs = await book([IDS.childMember], {
      special_needs: [{ family_member_id: SIBLING, note: "x" }],
    });
    expect(needs.ok).toBe(false);
  });

  it("replays the same request and refuses the same key with other children", async () => {
    const key = randomUUID();
    const first = await book([IDS.childMember, SIBLING], null, key);
    expect(first.ok, first.error).toBe(true);
    const again = await book([IDS.childMember, SIBLING], null, key);
    expect(again.ok, again.error).toBe(true);
    const changed = await book([IDS.childMember], null, key);
    expect(changed.ok).toBe(false);
    expect(String(changed.error)).toMatch(/BOOKING_DUPLICATE_REQUEST_CONFLICT/);
  });

  it("never lets the children or the extra price change afterwards", async () => {
    const id = await bookOk([IDS.childMember, SIBLING]);
    const res = await (async () => {
      try {
        await db.exec(`UPDATE public.bookings SET child_count = 1 WHERE id = '${id}'`);
        return { ok: true };
      } catch (error) {
        return { ok: false, error };
      }
    })();
    expect(res.ok).toBe(false);
  });
});

describe("babysitting: the children's notes stay private", () => {
  async function childRowsAs(userId: string, bookingId: string) {
    return asUser(db, userId, async () =>
      queryRows<{ full_name: string; allergies: string | null; special_needs_note: string | null }>(
        db,
        `SELECT full_name, allergies, special_needs_note FROM public.booking_children
          WHERE booking_id = $1 ORDER BY position`,
        [bookingId],
      ),
    );
  }

  it("shows the parent and admin, and the sitter only after she confirms", async () => {
    const id = await bookOk([IDS.childMember, SIBLING], {
      special_needs: [{ family_member_id: SIBLING, note: "Needs a quiet room" }],
    });

    const parent = await childRowsAs(IDS.customer, id);
    expect(parent.map((r) => r.full_name)).toEqual(["Child", "Sibling"]);
    expect(parent[1]?.allergies).toBe("Peanuts");
    expect(parent[1]?.special_needs_note).toBe("Needs a quiet room");

    expect(await childRowsAs(IDS.providerUser, id)).toHaveLength(0);
    expect(await childRowsAs(OTHER_CUSTOMER, id)).toHaveLength(0);
    expect(await childRowsAs(IDS.adminUser, id)).toHaveLength(2);

    await db.exec(`UPDATE public.bookings SET status = 'confirmed' WHERE id = '${id}'`);
    expect(await childRowsAs(IDS.providerUser, id)).toHaveLength(2);
  });

  it("clears the children's names and notes when the account is deleted", async () => {
    const def = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef('public.anonymize_account(uuid,boolean)'::regprocedure) AS def`,
    );
    expect(def[0]?.def).toMatch(/UPDATE public\.booking_children bc/);
    expect(def[0]?.def).toMatch(/special_needs_note = NULL/);
  });

  it("gives clients no way to write children rows", async () => {
    const id = await bookOk([IDS.childMember]);
    const res = await tryAsUser(
      db,
      IDS.customer,
      `INSERT INTO public.booking_children (booking_id, position, full_name) VALUES ($1, 9, 'x')`,
      [id],
    );
    expect(res.ok).toBe(false);
  });
});

describe("babysitting: the migration", () => {
  it("can run twice", async () => {
    const sql = readFileSync(
      path.resolve(
        process.cwd(),
        "supabase/migrations/20261201190000_babysitting_booking_details.sql",
      ),
      "utf8",
    );
    await db.exec(sql);
    const id = await bookOk([IDS.childMember, SIBLING]);
    expect(Number((await booking(id)).price_subtotal)).toBe(400);
  });
});

describe("babysitting: the sitter's terms", () => {
  it("lets the sitter set her extra price and special-needs experience within limits", async () => {
    const ok = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_babysitting_terms(75, true)`,
    );
    expect(ok.ok, ok.error).toBe(true);
    const bad = await tryAsUser(
      db,
      IDS.providerUser,
      `SELECT public.provider_set_babysitting_terms(-1, false)`,
    );
    expect(bad.ok).toBe(false);
    const terms = await asUser(db, IDS.customer, async () =>
      queryRows<{
        extra_child_price: string;
        special_needs_experience: boolean;
        age_groups: string[];
      }>(
        db,
        `SELECT extra_child_price::text, special_needs_experience, age_groups
           FROM public.babysitting_provider_terms(ARRAY[$1::uuid])`,
        [IDS.provider],
      ),
    );
    expect(Number(terms[0]?.extra_child_price)).toBe(75);
    expect(terms[0]?.special_needs_experience).toBe(true);
    expect(terms[0]?.age_groups).toEqual(["preschool", "school_age"]);
  });

  it("does not let a customer set a sitter's terms", async () => {
    const res = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.provider_set_babysitting_terms(10, false)`,
    );
    expect(res.ok).toBe(false);
  });
});
