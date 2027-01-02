/**
 * Contract: public.create_booking (19 arguments) and the BEFORE INSERT trigger
 * tg_validate_booking_service that prices every new booking.
 *
 * Latest definitions:
 *   create_booking .............. 20261128130000_quran_music_categories.sql:1854,
 *                                 patched in place (regprocedure text rewrite) by
 *                                 20261201220000_supervision_children_only.sql,
 *                                 20261206130000_elder_care_part_a.sql:725 (19-arg signature) and
 *                                 20261227120000_account_min_age_18.sql (R19)
 *   tg_validate_booking_service . 20261217200000_cert_badge_and_commission_required.sql
 *                                 (full body; commission now required)
 *
 * Rule inventory (rule -> test name below):
 *  R1  caller must be signed in ......................... "rule: unauthenticated caller is refused"
 *  R2  admin accounts cannot book ....................... "rule: admin account is refused"
 *  R3  suspended accounts cannot book ................... "rule: suspended customer is refused"
 *  R4  service mode is in_person or online .............. "rule: unknown service mode is refused"
 *  R5  idempotency key required ......................... "rule: missing idempotency key is refused"
 *  R6  end after start .................................. "rule: end before start is refused"
 *  R7  elder details only for elder care ................ "rule: elder care details on another service are refused"
 *  R8  elder care needs the elder ....................... "rule: elder care without an elder is refused"
 *  R9  elder care needs details ......................... "rule: elder care without details is refused"
 *  R10 at most 20 children per request .................. "rule: more than 20 children is refused"
 *  R11 children list is babysitting only ................ "rule: a children list on a lesson is refused"
 *  R12 babysitting details are babysitting only ......... "rule: babysitting details on a lesson are refused"
 *  R13 each child once .................................. "rule: the same child twice is refused"
 *  R14 first child equals the family member ............. "rule: first child must match the family member"
 *  R15 babysitting needs cameras / adult_present ........ "rule: babysitting without supervision is refused"
 *  R16 parent_online is online only ..................... "rule: parent_online on a home visit is refused"
 *  R17 online learner needs a birth date ................ "rule: online lesson without a birth date is refused"
 *  R18 online under 12 needs a parent and parent_online . "rule: online child under 12 without parent supervision is refused"
 *  R19 self-booked online learner is 18+ ................ "rule: online self-booking under 18 is refused"
 *  R20 idempotent replay returns the same booking ....... "rule: same key and same details replays the booking"
 *  R21 same key, other details is a conflict ............ "rule: same key with different details is refused"
 *  R22 sitter max_children_per_booking .................. "rule: more children than the sitter takes is refused"
 *  R23 every child belongs to the customer .............. "rule: a child of another customer is refused"
 *  R24 sitter takes the child's age group ............... "rule: a child age the sitter does not take is refused"
 *  R25 babysitting needs a child ........................ "rule: babysitting without a child is refused"
 *  R26 tutor audience kids / adults ..................... covered by final-r4-fixes.test.ts ("refuses … kids-only / adults-only tutor")
 *  R27 minimum notice (settings + provider) ............. "rule: a start time inside the notice window is refused"
 *  R28 elder care: nurse verified, gender, min hours .... covered by elder-care-part-a.test.ts
 *  R29 zone coverage (marketplace eligibility) .......... "rule: an address outside the provider zones is refused"
 *  R30 address belongs to the customer .................. "rule: another customer's address is refused"
 *  R31 provider approved for this service ............... "rule: a service the provider is not approved for is refused"
 *  R32 provider on vacation is not bookable ............. "rule: a provider on vacation is refused"
 *  R33 provider blocked by unpaid platform balance ...... "rule: a settlement-blocked provider is refused"
 *  R34 no overlapping booking for the provider .......... "rule: an overlapping slot is refused"
 *  R35 slot inside provider availability ................ "rule: a slot outside availability is refused"
 *  R36 prices computed on the server .................... "rule: price comes from the server, scaled by hours"
 *  R37 client-priced direct insert refused .............. "rule: a direct insert with a client price is refused"
 *  R38 commission snapshot (percent, amount, net) ....... "rule: commission snapshot is stored and consistent"
 *  R39 new bookings start pending ....................... "rule: a new booking is pending"
 *  R40 missing commission setting refuses the booking .... "rule: a missing commission setting refuses the booking"
 *  R41 null / invalid commission refuses the booking ..... "rule: a null or invalid commission setting refuses the booking"
 *  R42 settings write path refuses a commission that ..... "rule: the billing settings refuse a missing, null or out-of-range commission"
 *      would stop bookings (tg_validate_billing_settings, Arabic BILLING_INVALID_COMMISSION)
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  lifecycleBookingBaseDate,
  queryRows,
  seedLifecycleBooking,
  tryAsAnon,
  tryAsUser,
} from "../booking-lifecycle.harness";
import { cairoDatePlusDays } from "../cairo-stable-booking-date";
import { serviceIdBySlug, withStub, type TryResult } from "./contract.harness";

let db: PGlite;
let babysitting: string;
let tutoring: string;
let elder: string;
let dayOffset = 120;

const KIDS = {
  second: "00000000-0000-0000-0000-00000000c602",
  third: "00000000-0000-0000-0000-00000000c603",
  fourth: "00000000-0000-0000-0000-00000000c604",
  infant: "00000000-0000-0000-0000-00000000c605",
  foreign: "00000000-0000-0000-0000-00000000c606",
} as const;
const FAR_ADDRESS = "00000000-0000-0000-0000-00000000a512";
const FOREIGN_ADDRESS = "00000000-0000-0000-0000-00000000a513";
// Owner of the "someone else's" child and address: another pure customer
// (customer-only rows may not belong to a provider, 20261221100000).
const OTHER_CUSTOMER = "00000000-0000-0000-0000-00000000c6ff";

type BookOpts = {
  user?: string;
  provider?: string;
  service?: string;
  address?: string | null;
  date?: string;
  start?: string;
  hours?: number;
  startSql?: string;
  endSql?: string;
  key?: string | null;
  family?: string | null;
  supervision?: string | null;
  mode?: string;
  children?: string[] | null;
  babysitting?: unknown;
  elder?: unknown;
};

function nextDate(): string {
  dayOffset += 1;
  return cairoDatePlusDays(lifecycleBookingBaseDate(), dayOffset);
}

function bookSql(o: BookOpts): { sql: string; params: unknown[] } {
  const date = o.date ?? nextDate();
  const start = o.start ?? "10:00";
  const hours = o.hours ?? 2;
  // Custom expressions still reference $4..$6 (as a zero interval) so every parameter has a type.
  const zero = `((($4::date + $5::time) - ($4::date + $5::time)) * $6::int)`;
  const startExpr = o.startSql
    ? `(${o.startSql} + ${zero})`
    : `(($4::date + $5::time) AT TIME ZONE 'Africa/Cairo')`;
  const endExpr = o.endSql ?? `(($4::date + $5::time) AT TIME ZONE 'Africa/Cairo') + make_interval(hours => $6::int)`;
  return {
    sql: `SELECT public.create_booking(
      p_provider_id => $1::uuid,
      p_service_id => $2::uuid,
      p_address_id => $3::uuid,
      p_start_at => ${startExpr},
      p_end_at => ${endExpr},
      p_idempotency_key => $7::uuid,
      p_family_member_id => $8::uuid,
      p_supervision_mode => $9::text,
      p_service_mode => $10::text,
      p_children => $11::uuid[],
      p_babysitting_details => $12::jsonb,
      p_elder_care_details => $13::jsonb
    ) AS result`,
    params: [
      o.provider ?? IDS.provider,
      o.service ?? babysitting,
      o.address === undefined ? IDS.address : o.address,
      date,
      start,
      hours,
      o.key === undefined ? randomUUID() : o.key,
      o.family === undefined ? IDS.childMember : o.family,
      o.supervision === undefined ? "adult_present" : o.supervision,
      o.mode ?? "in_person",
      o.children ?? null,
      o.babysitting === undefined ? null : JSON.stringify(o.babysitting),
      o.elder === undefined ? null : JSON.stringify(o.elder),
    ],
  };
}

async function book(o: BookOpts = {}): Promise<TryResult> {
  const { sql, params } = bookSql(o);
  return tryAsUser(db, o.user ?? IDS.customer, sql, params);
}

function bookingIdOf(r: TryResult): string {
  expect(r.error).toBeUndefined();
  const id = (r.rows?.[0]?.result as { booking_id?: string } | undefined)?.booking_id;
  expect(id).toBeTruthy();
  return id as string;
}

async function bookingRow(id: string) {
  return (
    await queryRows<Record<string, string | null>>(
      db,
      `SELECT status::text AS status, price_subtotal::text AS subtotal, price_discount::text AS discount,
              price_total::text AS total, price_extras_total::text AS extras, price_travel_fee::text AS travel,
              price_commission_percent::text AS pct, price_commission_amount::text AS commission,
              price_provider_net::text AS net
       FROM public.bookings WHERE id = $1`,
      [id],
    )
  )[0]!;
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db, { status: "confirmed" });
  babysitting = await serviceIdBySlug(db, "hourly-babysitting");
  tutoring = await serviceIdBySlug(db, "school-subject-tutoring");
  elder = await serviceIdBySlug(db, "elderly-companionship");
  const infantDob = cairoDatePlusDays(lifecycleBookingBaseDate(), -60);
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data)
    VALUES ('${OTHER_CUSTOMER}', '{"full_name":"Other Customer"}')
    ON CONFLICT (id) DO NOTHING;
  `);
  await asServiceRole(db, () =>
    db.exec(`
      INSERT INTO public.family_members (id, customer_id, full_name, relationship, date_of_birth, is_active) VALUES
        ('${KIDS.second}', '${IDS.customer}', 'Second Child', 'son', DATE '2019-03-01', true),
        ('${KIDS.third}', '${IDS.customer}', 'Third Child', 'son', DATE '2019-04-01', true),
        ('${KIDS.fourth}', '${IDS.customer}', 'Fourth Child', 'daughter', DATE '2019-05-01', true),
        ('${KIDS.infant}', '${IDS.customer}', 'Baby', 'daughter', DATE '${infantDob}', true),
        ('${KIDS.foreign}', '${OTHER_CUSTOMER}', 'Not Yours', 'son', DATE '2019-03-01', true)
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.addresses (id, user_id, label, line1, city, lat, lng, is_default) VALUES
        ('${FAR_ADDRESS}', '${IDS.customer}', 'other', 'Far away', 'Aswan', 24.09, 32.90, false),
        ('${FOREIGN_ADDRESS}', '${OTHER_CUSTOMER}', 'home', 'Someone else', 'Cairo', 30.05, 31.25, false)
      ON CONFLICT (id) DO NOTHING;
    `),
  );
}, 180_000);

afterAll(async () => {
  await db?.close();
});

describe("create_booking contract: caller and request shape", () => {
  it("rule: unauthenticated caller is refused", async () => {
    const { sql, params } = bookSql({});
    const r = await tryAsAnon(db, sql, params);
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/BOOKING_UNAUTHORIZED|permission denied/);
  });

  it("rule: admin account is refused", async () => {
    expect((await book({ user: IDS.adminUser })).error).toMatch(/admin_account_restricted/);
  });

  it("rule: suspended customer is refused", async () => {
    await asServiceRole(db, () => db.query("UPDATE public.profiles SET is_suspended = true WHERE id = $1", [IDS.customer]));
    try {
      expect((await book()).error).toMatch(/BOOKING_UNAUTHORIZED: Account is suspended/);
    } finally {
      await asServiceRole(db, () =>
        db.query("UPDATE public.profiles SET is_suspended = false WHERE id = $1", [IDS.customer]),
      );
    }
  });

  it("rule: unknown service mode is refused", async () => {
    expect((await book({ mode: "teleport" })).error).toMatch(/Invalid service mode/);
  });

  it("rule: missing idempotency key is refused", async () => {
    expect((await book({ key: null })).error).toMatch(/Idempotency key is required/);
  });

  it("rule: end before start is refused", async () => {
    expect((await book({ hours: -1 })).error).toMatch(/Invalid booking time range/);
  });
});

describe("create_booking contract: service-specific inputs", () => {
  it("rule: elder care details on another service are refused", async () => {
    expect((await book({ elder: { x: 1 } })).error).toMatch(/Elder care details are only for elder care/);
  });

  it("rule: elder care without an elder is refused", async () => {
    expect((await book({ service: elder, family: null, supervision: null, elder: {} })).error).toMatch(
      /Choose the elder for this booking/,
    );
  });

  it("rule: elder care without details is refused", async () => {
    expect((await book({ service: elder, family: IDS.childMember, supervision: null })).error).toMatch(
      /Elder care details are required/,
    );
  });

  it("rule: more than 20 children is refused", async () => {
    const many = Array.from({ length: 21 }, () => randomUUID());
    expect((await book({ children: many, family: null })).error).toMatch(/Too many children/);
  });

  it("rule: a children list on a lesson is refused", async () => {
    expect((await book({ service: tutoring, children: [IDS.childMember] })).error).toMatch(
      /children list is only for babysitting/,
    );
  });

  it("rule: babysitting details on a lesson are refused", async () => {
    expect((await book({ service: tutoring, babysitting: { tasks: [] } })).error).toMatch(
      /Babysitting details are only for babysitting/,
    );
  });

  it("rule: the same child twice is refused", async () => {
    expect((await book({ children: [IDS.childMember, IDS.childMember], family: null })).error).toMatch(
      /Each child can be chosen once/,
    );
  });

  it("rule: first child must match the family member", async () => {
    expect((await book({ children: [KIDS.second, IDS.childMember], family: IDS.childMember })).error).toMatch(
      /first child must match/,
    );
  });

  it("rule: babysitting without supervision is refused", async () => {
    expect((await book({ supervision: null })).error).toMatch(/BOOKING_SUPERVISION_REQUIRED/);
  });

  it("rule: babysitting supervision must match who is home", async () => {
    const details = { home_presence: "alone", pets: ["none"] };
    expect(
      (await book({ supervision: "adult_present", babysitting: details })).error,
    ).toMatch(/BOOKING_BABYSITTING_SUPERVISION_MISMATCH/);
    expect(
      (await book({ supervision: "cameras", babysitting: details })).ok,
    ).toBe(true);
    const family = { home_presence: "family_present", pets: ["none"] };
    expect((await book({ supervision: "cameras", babysitting: family })).ok).toBe(true);
    expect((await book({ supervision: "adult_present", babysitting: family })).ok).toBe(true);
    expect((await book({ supervision: null, babysitting: family })).error).toMatch(
      /BOOKING_SUPERVISION_REQUIRED/,
    );
  });

  it("rule: parent_online on a home visit is refused", async () => {
    expect((await book({ supervision: "parent_online" })).error).toMatch(/BOOKING_SUPERVISION_REQUIRED/);
  });
});

describe("create_booking contract: online learner age", () => {
  it("rule: online lesson without a birth date is refused", async () => {
    await withStub(
      db,
      "public.booking_online_age_years(uuid, uuid)",
      `CREATE OR REPLACE FUNCTION public.booking_online_age_years(p_customer_id uuid, p_family_member_id uuid)
       RETURNS integer LANGUAGE sql STABLE AS $$ SELECT NULL::integer $$;`,
      async () => {
        expect(
          (await book({ service: tutoring, mode: "online", family: null, supervision: null, address: null })).error,
        ).toMatch(/BOOKING_ONLINE_BIRTH_DATE_REQUIRED/);
      },
    );
  });

  it("rule: online child under 12 without parent supervision is refused", async () => {
    expect(
      (await book({ service: tutoring, mode: "online", family: IDS.childMember, supervision: null, address: null }))
        .error,
    ).toMatch(/BOOKING_PARENT_SUPERVISION_REQUIRED/);
  });

  it("rule: online self-booking under 18 is refused", async () => {
    const answerAt = (age: number) =>
      withStub(
        db,
        "public.booking_online_age_years(uuid, uuid)",
        `CREATE OR REPLACE FUNCTION public.booking_online_age_years(p_customer_id uuid, p_family_member_id uuid)
         RETURNS integer LANGUAGE sql STABLE AS $$ SELECT ${age} $$;`,
        async () =>
          (await book({ service: tutoring, mode: "online", family: null, supervision: null, address: null })).error,
      );
    for (const age of [10, 12, 17]) {
      expect(await answerAt(age), String(age)).toMatch(/^BOOKING_GUARDIAN_CONSENT_REQUIRED: /);
    }
    // From 18 the request goes on to the later rules (this fixture has no online lesson set up).
    for (const age of [18, 40]) {
      expect(await answerAt(age), String(age)).not.toMatch(
        /GUARDIAN_CONSENT|AGE_MINIMUM|BIRTH_DATE/,
      );
    }
  });
});

describe("create_booking contract: idempotency and duplicates", () => {
  it("rule: same key and same details replays the booking", async () => {
    const key = randomUUID();
    const date = nextDate();
    const first = bookingIdOf(await book({ key, date }));
    const again = await book({ key, date });
    expect(again.error).toBeUndefined();
    const payload = again.rows?.[0]?.result as { booking_id: string; created: boolean; idempotent_replay: boolean };
    expect(payload.booking_id).toBe(first);
    expect(payload.created).toBe(false);
    expect(payload.idempotent_replay).toBe(true);
    const count = await queryRows<{ n: string }>(
      db,
      "SELECT count(*)::text AS n FROM public.bookings WHERE customer_id = $1 AND idempotency_key = $2",
      [IDS.customer, key],
    );
    expect(count[0]?.n).toBe("1");
  });

  it("rule: same key with different details is refused", async () => {
    const key = randomUUID();
    bookingIdOf(await book({ key }));
    expect((await book({ key })).error).toMatch(/BOOKING_DUPLICATE_REQUEST_CONFLICT/);
  });

  it("rule: an overlapping slot is refused", async () => {
    const date = nextDate();
    bookingIdOf(await book({ date }));
    expect((await book({ date, start: "11:00" })).error).toMatch(/BOOKING_SLOT_UNAVAILABLE|BOOKING_PROVIDER_INELIGIBLE/);
  });
});

describe("create_booking contract: children and the sitter", () => {
  it("rule: more children than the sitter takes is refused", async () => {
    const r = await book({ children: [IDS.childMember, KIDS.second, KIDS.third, KIDS.fourth], family: null });
    expect(r.error).toMatch(/BOOKING_TOO_MANY_CHILDREN/);
  });

  it("rule: a child of another customer is refused", async () => {
    expect((await book({ family: KIDS.foreign })).error).toMatch(/does not belong to this customer|BOOKING_UNAUTHORIZED/);
    expect((await book({ children: [IDS.childMember, KIDS.foreign], family: null })).error).toMatch(
      /does not belong to this customer/,
    );
  });

  it("rule: a child age the sitter does not take is refused", async () => {
    expect((await book({ family: KIDS.infant })).error).toMatch(/BOOKING_CHILD_AGE_NOT_ACCEPTED/);
  });

  it("rule: babysitting without a child is refused", async () => {
    const r = await book({ family: null });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/BOOKING_/);
  });
});

describe("create_booking contract: provider eligibility", () => {
  it("rule: a start time inside the notice window is refused", async () => {
    const r = await book({ startSql: "now() + interval '30 minutes'", endSql: "now() + interval '150 minutes'" });
    expect(r.error).toMatch(/too soon/);
  });

  it("rule: an address outside the provider zones is refused", async () => {
    expect((await book({ address: FAR_ADDRESS })).error).toMatch(/BOOKING_PROVIDER_INELIGIBLE/);
  });

  it("rule: another customer's address is refused", async () => {
    const r = await book({ address: FOREIGN_ADDRESS });
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/BOOKING_|address/i);
  });

  it("rule: a service the provider is not approved for is refused", async () => {
    expect((await book({ service: tutoring })).error).toMatch(/BOOKING_PROVIDER_INELIGIBLE/);
  });

  it("rule: a provider on vacation is refused", async () => {
    await asServiceRole(db, () =>
      db.query("UPDATE public.providers SET vacation_mode = true WHERE id = $1", [IDS.otherProvider]),
    );
    try {
      expect((await book({ provider: IDS.otherProvider })).error).toMatch(/BOOKING_PROVIDER_INELIGIBLE/);
    } finally {
      await asServiceRole(db, () =>
        db.query("UPDATE public.providers SET vacation_mode = false WHERE id = $1", [IDS.otherProvider]),
      );
    }
  });

  it("rule: a settlement-blocked provider is refused", async () => {
    await withStub(
      db,
      "public.provider_cash_debt_blocked_core(uuid)",
      `CREATE OR REPLACE FUNCTION public.provider_cash_debt_blocked_core(p_provider_id uuid)
       RETURNS boolean LANGUAGE sql STABLE AS $$ SELECT true $$;`,
      async () => {
        expect((await book()).error).toMatch(/BOOKING_PROVIDER_SETTLEMENT_BLOCKED/);
      },
    );
  });

  it("rule: a slot outside availability is refused", async () => {
    const saved = await queryRows<{ weekday: number; start_time: string; end_time: string }>(
      db,
      "SELECT weekday, start_time::text, end_time::text FROM public.availability_rules WHERE provider_id = $1",
      [IDS.otherProvider],
    );
    await asServiceRole(db, () =>
      db.query("DELETE FROM public.availability_rules WHERE provider_id = $1", [IDS.otherProvider]),
    );
    try {
      const r = await book({ provider: IDS.otherProvider });
      expect(r.ok).toBe(false);
      expect(r.error).toMatch(/BOOKING_SLOT_UNAVAILABLE|BOOKING_PROVIDER_INELIGIBLE/);
    } finally {
      await asServiceRole(db, async () => {
        for (const row of saved) {
          await db.query(
            "INSERT INTO public.availability_rules (provider_id, weekday, start_time, end_time) VALUES ($1, $2, $3::time, $4::time)",
            [IDS.otherProvider, row.weekday, row.start_time, row.end_time],
          );
        }
      });
    }
  });
});

describe("create_booking contract: price and commission", () => {
  it("rule: a new booking is pending", async () => {
    const id = bookingIdOf(await book());
    expect((await bookingRow(id)).status).toBe("pending");
  });

  it("rule: price comes from the server, scaled by hours", async () => {
    const two = await bookingRow(bookingIdOf(await book({ hours: 2 })));
    const four = await bookingRow(bookingIdOf(await book({ hours: 4 })));
    expect(Number(two.subtotal)).toBeGreaterThan(0);
    expect(Number(four.subtotal)).toBeCloseTo(Number(two.subtotal) * 2, 2);
    expect(Number(two.total)).toBeGreaterThan(0);
  });

  it("rule: a direct insert with a client price is refused", async () => {
    const date = nextDate();
    const r = await tryAsUser(
      db,
      IDS.customer,
      `INSERT INTO public.bookings (customer_id, provider_id, service_id, address_id, family_member_id,
         start_at, end_at, status, price_subtotal, price_discount, price_total, idempotency_key, supervision_mode)
       VALUES ($1, $2, $3, $4, $5, ($6::date + time '10:00') AT TIME ZONE 'Africa/Cairo',
         ($6::date + time '12:00') AT TIME ZONE 'Africa/Cairo', 'pending', 1, 0, 1, gen_random_uuid(), 'adult_present')
       RETURNING id`,
      [IDS.customer, IDS.provider, babysitting, IDS.address, IDS.childMember, date],
    );
    expect(r.ok).toBe(false);
  });

  it("rule: commission snapshot is stored and consistent", async () => {
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.settings SET value = COALESCE(value, '{}'::jsonb) || jsonb_build_object('commission_percent', 20)
         WHERE key = 'billing'`,
      ),
    );
    const row = await bookingRow(bookingIdOf(await book()));
    expect(Number(row.pct)).toBe(20);
    expect(row.pct).not.toBeNull();
    const base = Number(row.subtotal) + Number(row.extras);
    const commission = Math.round(base * Number(row.pct)) / 100;
    expect(Number(row.commission)).toBeCloseTo(commission, 2);
    expect(Number(row.net)).toBeCloseTo(base + Number(row.travel) - Number(row.commission), 2);
  });

  // R40-R42 (20261217200000). forceBilling writes past the settings guard to reach states
  // that older data or a bad write could leave; the original value is restored after each.
  async function billingValue(): Promise<string> {
    const rows = await queryRows<{ v: string }>(db, `SELECT value::text AS v FROM public.settings WHERE key = 'billing'`);
    return rows[0]!.v;
  }
  async function forceBilling(sql: string) {
    await db.exec(`
      SET session_replication_role = replica;
      UPDATE public.settings SET value = ${sql} WHERE key = 'billing';
      SET session_replication_role = origin;
    `);
  }
  async function bookingsCount(): Promise<number> {
    const rows = await queryRows<{ n: number }>(db, `SELECT count(*)::int AS n FROM public.bookings`);
    return rows[0]?.n ?? 0;
  }

  it("rule: a missing commission setting refuses the booking", async () => {
    const original = await billingValue();
    await forceBilling(`value - 'commission_percent' - 'commission_percent_online'`);
    const before = await bookingsCount();
    const r = await book();
    expect(r.ok).toBe(false);
    expect(r.error).toMatch(/BOOKING_COMMISSION_SETTING_INVALID/);
    expect(await bookingsCount()).toBe(before);
    await forceBilling(`'${original}'::jsonb`);
  });

  it("rule: a null or invalid commission setting refuses the booking", async () => {
    const original = await billingValue();
    for (const bad of [`'null'`, `'"abc"'`, `'150'`, `'-5'`, `'12.345'`]) {
      await forceBilling(`jsonb_set(value, '{commission_percent}', ${bad}::jsonb)`);
      const r = await book();
      expect(r.ok, `commission ${bad}`).toBe(false);
      expect(r.error, `commission ${bad}`).toMatch(/BOOKING_COMMISSION_SETTING_INVALID/);
    }
    // A valid rate spelled with trailing zeros is accepted (checked by value, not spelling).
    await forceBilling(`jsonb_set(value, '{commission_percent}', '12.500'::jsonb)`);
    const ok = await book();
    expect(ok.error).toBeUndefined();
    expect(Number((await bookingRow(bookingIdOf(ok))).pct)).toBe(12.5);
    await forceBilling(`'${original}'::jsonb`);
  });

  it("rule: the billing settings refuse a missing, null or out-of-range commission", async () => {
    const original = await billingValue();
    const cases = [
      `value - 'commission_percent'`,
      `value - 'commission_percent_online'`,
      `jsonb_set(value, '{commission_percent}', 'null')`,
      `jsonb_set(value, '{commission_percent_online}', 'null')`,
      `jsonb_set(value, '{commission_percent}', '-1')`,
      `jsonb_set(value, '{commission_percent}', '120')`,
      `jsonb_set(value, '{commission_percent_online}', '51')`,
      `jsonb_set(value, '{commission_percent}', '"15"')`,
    ];
    for (const sql of cases) {
      let err: string | undefined;
      try {
        await db.exec(`UPDATE public.settings SET value = ${sql} WHERE key = 'billing';`);
      } catch (e) {
        err = (e as Error).message;
      }
      expect(err, sql).toMatch(/BILLING_INVALID_COMMISSION/);
      expect(err, sql).toMatch(/نسبة العمولة/);
    }
    await db.exec(`UPDATE public.settings SET value = value || '{"commission_percent": 12.5, "commission_percent_online": 0}'::jsonb WHERE key = 'billing';`);
    await forceBilling(`'${original}'::jsonb`);
  });
});
