import { readFileSync } from "node:fs";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createProviderLifecycleDb,
  queryRows,
  tryAsUser,
} from "./provider-lifecycle.harness";
import { grantAdminOnlyRole } from "./migration-replay.harness";

// An account stays while a case about the person is open, and only then.

const MIGRATION = path.resolve(
  process.cwd(),
  "supabase/migrations/20261228110000_account_deletion_open_case.sql",
);

const U = {
  customer: "00000000-0000-0000-0000-0000000d0001",
  providerUser: "00000000-0000-0000-0000-0000000d0011",
  otherUser: "00000000-0000-0000-0000-0000000d0012",
  admin: "00000000-0000-0000-0000-0000000d0021",
  provider: "00000000-0000-0000-0000-0000000d0111",
  booking: "00000000-0000-0000-0000-0000000d0201",
  conversation: "00000000-0000-0000-0000-0000000d0301",
  customerMessage: "00000000-0000-0000-0000-0000000d0401",
  review: "00000000-0000-0000-0000-0000000d0501",
  case: "00000000-0000-0000-0000-0000000d0601",
} as const;

const BLOCKED = { ok: false, reason: "under_review" };
const ALLOWED = { ok: true };

let db: PGlite;

/** Test rows go in without triggers; everything under test runs with them on. */
async function insertRaw(sql: string) {
  await db.exec(
    `SET session_replication_role = replica; ${sql}; SET session_replication_role = origin;`,
  );
}

async function check(userId: string): Promise<unknown> {
  const r = await tryAsUser(db, userId, "SELECT public.account_deletion_check() AS c");
  if (!r.ok) throw new Error(r.error);
  return r.rows![0]!.c;
}

async function deleteError(userId: string): Promise<string | null> {
  try {
    await asServiceRole(db, () =>
      db.query("SELECT public.anonymize_account($1::uuid, true)", [userId]),
    );
    return null;
  } catch (error) {
    return (error as Error).message;
  }
}

async function expectBlocked(userId: string) {
  expect(await check(userId)).toEqual(BLOCKED);
  expect(await deleteError(userId)).toMatch(/account_deletion_blocked/);
}

const incident = (status: string, severity = "low") =>
  insertRaw(`INSERT INTO public.provider_incidents (id, provider_id, booking_id, reported_by, kind, severity, status, description)
    VALUES ('${U.case}', '${U.provider}', '${U.booking}', '${U.customer}', 'safety', '${severity}', '${status}', 'text')`);

type Report = { subject: "chat_message" | "chat_thread" | "review"; by: string; status?: string };
const ugcReport = ({ subject, by, status = "open" }: Report) =>
  insertRaw(`INSERT INTO public.ugc_reports (id, subject_type, reason, message_id, conversation_id, review_id, booking_id, reported_by, reporter_role, status)
    VALUES ('${U.case}', '${subject}', 'other',
      ${subject === "chat_message" ? `'${U.customerMessage}'` : "NULL"},
      ${subject === "review" ? "NULL" : `'${U.conversation}'`},
      ${subject === "review" ? `'${U.review}'` : "NULL"},
      '${U.booking}', '${by}', '${by === U.customer ? "customer" : "provider"}', '${status}')`);

const dispute = (status: string) =>
  insertRaw(`INSERT INTO public.disputes (id, booking_id, opened_by, opened_by_role, previous_status, reason, description, status)
    VALUES ('${U.case}', '${U.booking}', '${U.customer}', 'customer', 'in_progress', 'quality', 'text', '${status}')`);

const lessonReport = (category: string, by: string, status = "open") =>
  insertRaw(`INSERT INTO public.online_lesson_issue_reports (id, booking_id, reported_by, reporter_role, category, description, status)
    VALUES ('${U.case}', '${U.booking}', '${by}', '${by === U.customer ? "customer" : "provider"}', '${category}', 'long enough text', '${status}')`);

beforeAll(async () => {
  db = await createProviderLifecycleDb();
  await db.exec("BEGIN");
  const [service] = await queryRows<{ id: string }>(
    db,
    "SELECT id FROM public.services WHERE slug = 'hourly-babysitting'",
  );
  const people = [U.customer, U.providerUser, U.otherUser, U.admin];
  await insertRaw(`
    INSERT INTO auth.users (id) VALUES ${people.map((id) => `('${id}')`).join(",")};
    INSERT INTO public.profiles (id, full_name, locale) VALUES ${people.map((id) => `('${id}', 'Person', 'en')`).join(",")};
    INSERT INTO public.user_roles (user_id, role) VALUES
      ('${U.customer}', 'customer'), ('${U.providerUser}', 'provider'), ('${U.otherUser}', 'customer');
    INSERT INTO public.providers (id, profile_id, hourly_rate, onboarding_status, is_active) VALUES
      ('${U.provider}', '${U.providerUser}', 150, 'APPROVED', true);
    INSERT INTO public.bookings (id, customer_id, provider_id, service_id, start_at, end_at, status, price_subtotal, price_total) VALUES
      ('${U.booking}', '${U.customer}', '${U.provider}', '${service!.id}', now() - interval '3 days', now() - interval '3 days' + interval '2 hours', 'completed', 300, 300);
    INSERT INTO public.conversations (id, booking_id, customer_id, provider_user_id) VALUES
      ('${U.conversation}', '${U.booking}', '${U.customer}', '${U.providerUser}');
    INSERT INTO public.messages (id, conversation_id, sender_id, body, sender_role) VALUES
      ('${U.customerMessage}', '${U.conversation}', '${U.customer}', 'hello', 'customer');
    INSERT INTO public.reviews (id, booking_id, customer_id, provider_id, rating, comment) VALUES
      ('${U.review}', '${U.booking}', '${U.customer}', '${U.provider}', 1, 'text')`);
  await grantAdminOnlyRole(db, U.admin);
}, 180_000);

beforeEach(async () => {
  await db.exec("SAVEPOINT one_case");
});
afterEach(async () => {
  await db.exec("ROLLBACK TO SAVEPOINT one_case; RELEASE SAVEPOINT one_case");
});
afterAll(async () => {
  await db?.exec("ROLLBACK");
  await db?.close();
});

describe("account deletion and open cases", () => {
  it("allows deletion when nothing is open", async () => {
    expect(await check(U.customer)).toEqual(ALLOWED);
    expect(await check(U.providerUser)).toEqual(ALLOWED);
    expect(await deleteError(U.customer)).toBeNull();
    expect(await deleteError(U.providerUser)).toBeNull();
  });

  it.each(["open", "investigating"])(
    "an incident that is %s keeps the provider only",
    async (s) => {
      await incident(s);
      await expectBlocked(U.providerUser);
      expect(await check(U.customer)).toEqual(ALLOWED);
      expect(await deleteError(U.customer)).toBeNull();
    },
  );

  it.each(["resolved", "dismissed"])("an incident that is %s does not block", async (s) => {
    await incident(s, "critical");
    expect(await check(U.providerUser)).toEqual(ALLOWED);
    expect(await deleteError(U.providerUser)).toBeNull();
  });

  it.each([
    ["chat_message", U.providerUser, U.customer],
    ["chat_thread", U.providerUser, U.customer],
    ["chat_thread", U.customer, U.providerUser],
    ["review", U.providerUser, U.customer],
  ] as const)("an open %s report keeps the reported person only", async (subject, by, about) => {
    await ugcReport({ subject, by });
    await expectBlocked(about);
    expect(await check(by)).toEqual(ALLOWED);
    expect(await deleteError(by)).toBeNull();
  });

  it.each([
    ["another person", U.otherUser, "customer"],
    ["another person marked as provider", U.otherUser, "provider"],
  ])("a review report from %s blocks nobody but stays in the admin list", async (_, by, role) => {
    await ugcReport({ subject: "review", by });
    await insertRaw(`UPDATE public.ugc_reports SET reporter_role = '${role}'`);
    expect(await check(U.customer)).toEqual(ALLOWED);
    expect(await check(U.providerUser)).toEqual(ALLOWED);
    expect(await deleteError(U.customer)).toBeNull();
    const listed = await tryAsUser(
      db,
      U.admin,
      "SELECT id FROM public.ugc_reports WHERE status = 'open'",
    );
    expect(listed.rows).toEqual([{ id: U.case }]);
  });

  it.each([
    ["chat_message", U.providerUser, U.customer],
    ["chat_thread", U.providerUser, U.customer],
    ["chat_thread", U.customer, U.providerUser],
    ["review", U.providerUser, U.customer],
  ] as const)(
    "a second %s report after a dismissed one does not block",
    async (subject, by, about) => {
      await ugcReport({ subject, by, status: "dismissed" });
      await insertRaw(`UPDATE public.ugc_reports SET id = gen_random_uuid()`);
      await ugcReport({ subject, by });
      expect(await check(about)).toEqual(ALLOWED);
      expect(await deleteError(about)).toBeNull();
    },
  );

  it.each([
    ["chat_message", U.providerUser, U.customer],
    ["chat_thread", U.customer, U.providerUser],
    ["review", U.providerUser, U.customer],
  ] as const)(
    "a second %s report after a resolved one still blocks",
    async (subject, by, about) => {
      await ugcReport({ subject, by, status: "resolved" });
      await insertRaw(`UPDATE public.ugc_reports SET id = gen_random_uuid()`);
      await ugcReport({ subject, by });
      await expectBlocked(about);
    },
  );

  it("a dismissed report on something else, or from someone else, does not lift the guard", async () => {
    await ugcReport({ subject: "chat_thread", by: U.providerUser, status: "dismissed" });
    await insertRaw(`UPDATE public.ugc_reports SET id = gen_random_uuid()`);
    await insertRaw(`INSERT INTO public.ugc_reports (subject_type, reason, message_id, conversation_id, reported_by, reporter_role, status)
      VALUES ('chat_message', 'other', '${U.customerMessage}', '${U.conversation}', '${U.otherUser}', 'customer', 'dismissed')`);
    await ugcReport({ subject: "chat_message", by: U.providerUser });
    await expectBlocked(U.customer);
  });

  it.each(["resolved", "dismissed"])("a %s report does not block", async (status) => {
    await ugcReport({ subject: "chat_message", by: U.providerUser, status });
    expect(await check(U.customer)).toEqual(ALLOWED);
    expect(await deleteError(U.customer)).toBeNull();
  });

  it.each(["open", "info_requested"])(
    "a dispute that is %s keeps both parties, also when the booking has moved on",
    async (status) => {
      await dispute(status);
      await expectBlocked(U.customer);
      await expectBlocked(U.providerUser);
      expect(await check(U.otherUser)).toEqual(ALLOWED);
    },
  );

  it.each(["disputed", "confirmed"])("a %s booking keeps the booking reason", async (status) => {
    await dispute("open");
    await insertRaw(`UPDATE public.bookings SET status = '${status}' WHERE id = '${U.booking}'`);
    expect(await check(U.customer)).toEqual({ ok: false, reason: "active_bookings" });
    expect(await deleteError(U.customer)).toMatch(/account_deletion_blocked/);
  });

  it.each(["resolved", "rejected"])("a %s dispute does not block", async (status) => {
    await dispute(status);
    expect(await check(U.customer)).toEqual(ALLOWED);
    expect(await check(U.providerUser)).toEqual(ALLOWED);
  });

  it("an open lesson behaviour report keeps the other party only", async () => {
    await lessonReport("behavior", U.customer);
    await expectBlocked(U.providerUser);
    expect(await check(U.customer)).toEqual(ALLOWED);
  });

  it.each([
    ["absence", "open"],
    ["connection", "open"],
    ["behavior", "resolved"],
    ["behavior", "rejected"],
  ])("a lesson report %s / %s does not block", async (category, status) => {
    await lessonReport(category, U.customer, status);
    expect(await check(U.providerUser)).toEqual(ALLOWED);
  });

  it("support tickets the person opened do not block", async () => {
    await insertRaw(`INSERT INTO public.support_tickets (booking_id, user_id, opened_by_role, category, subject, description, status)
      VALUES ('${U.booking}', '${U.customer}', 'customer', 'other', 'subject', 'text', 'open'),
             (NULL, '${U.providerUser}', 'provider', 'other', 'subject', 'text', 'pending')`);
    expect(await check(U.customer)).toEqual(ALLOWED);
    expect(await check(U.providerUser)).toEqual(ALLOWED);
    expect(await deleteError(U.customer)).toBeNull();
  });

  it("a case opened after the deletion does not stop a retry of the clean-up", async () => {
    expect(await deleteError(U.customer)).toBeNull();
    await ugcReport({ subject: "chat_message", by: U.providerUser });
    expect(await check(U.customer)).toEqual(ALLOWED);
    expect(await deleteError(U.customer)).toBeNull();
  });
});

describe("the admin closes the case", () => {
  const close = (userId: string, status = "resolved", notes: string | null = "Checked") =>
    tryAsUser(db, userId, "SELECT public.admin_close_provider_incident($1::uuid, $2, $3) AS id", [
      U.case,
      status,
      notes,
    ]);

  it.each(["resolved", "dismissed"])(
    "an incident closed as %s frees the account",
    async (status) => {
      await incident("investigating", "critical");
      const listed = await tryAsUser(
        db,
        U.admin,
        "SELECT id FROM public.provider_incidents WHERE status IN ('open', 'investigating')",
      );
      expect(listed.rows).toEqual([{ id: U.case }]);

      expect(await close(U.admin, status)).toMatchObject({ ok: true });
      const [row] = await queryRows(
        db,
        "SELECT status::text, resolution, resolved_by, resolved_at IS NOT NULL AS dated FROM public.provider_incidents",
      );
      expect(row).toEqual({ status, resolution: "Checked", resolved_by: U.admin, dated: true });
      const audit = await queryRows(
        db,
        "SELECT actor_id, reason, diff FROM public.audit_logs WHERE entity = 'provider_incidents'",
      );
      expect(audit).toEqual([{ actor_id: U.admin, reason: "Checked", diff: { status } }]);

      expect(await check(U.providerUser)).toEqual(ALLOWED);
      expect(await deleteError(U.providerUser)).toBeNull();
    },
  );

  it("refuses non-admins, an empty note, another status, and a closed case", async () => {
    await incident("open");
    for (const user of [U.providerUser, U.customer]) {
      expect((await close(user)).error).toMatch(/Admin authorization required/);
    }
    expect((await close(U.admin, "resolved", " ")).error).toMatch(/notes are required/);
    expect((await close(U.admin, "resolved", "x".repeat(2001))).error).toMatch(/2000 characters/);
    expect((await close(U.admin, "open")).error).toMatch(/Invalid incident status/);
    expect((await close(U.admin, "resolved", "x".repeat(2000))).ok).toBe(true);
    expect((await close(U.admin)).error).toMatch(/already closed/);
  });

  it.each(["open", "resolved"])("only an admin can read an incident that is %s", async (status) => {
    await incident(status);
    const read = (user: string) => tryAsUser(db, user, "SELECT id FROM public.provider_incidents");
    expect(await read(U.providerUser)).toEqual({ ok: true, rows: [] });
    expect(await read(U.customer)).toEqual({ ok: true, rows: [] });
    expect(await read(U.admin)).toEqual({ ok: true, rows: [{ id: U.case }] });
  });

  it("an admin cannot close a case about themselves", async () => {
    await incident("open");
    await insertRaw(
      `UPDATE public.providers SET profile_id = '${U.admin}' WHERE id = '${U.provider}'`,
    );
    expect((await close(U.admin)).error).toMatch(/INCIDENT_SELF_REVIEW/);
  });

  it("closing a content report and a dispute frees the account too", async () => {
    await ugcReport({ subject: "chat_message", by: U.providerUser });
    await dispute("info_requested");
    expect(
      await tryAsUser(
        db,
        U.admin,
        "SELECT public.admin_resolve_ugc_report($1::uuid, 'dismissed', 'ok')",
        [U.case],
      ),
    ).toMatchObject({ ok: true });
    expect(await check(U.customer)).toEqual(BLOCKED);
    expect(
      await tryAsUser(
        db,
        U.admin,
        "SELECT public.admin_resolve_dispute($1::uuid, 'rejected', 'ok', NULL)",
        [U.case],
      ),
    ).toMatchObject({ ok: true });
    expect(await check(U.customer)).toEqual(ALLOWED);
  });
});

describe("the migration", () => {
  it("is safe to run again, and keeps settings and grants", async () => {
    const state = () =>
      queryRows(
        db,
        `SELECT p.oid::regprocedure::text AS fn, md5(p.prosrc) AS body, p.prosecdef, p.proconfig, p.proowner::regrole::text AS owner,
                has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
                has_function_privilege('authenticated', p.oid, 'EXECUTE') AS signed_in,
                has_function_privilege('service_role', p.oid, 'EXECUTE') AS service
           FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace
            AND p.proname IN ('account_deletion_check', 'anonymize_account', 'account_deletion_has_open_case', 'admin_close_provider_incident')
          ORDER BY 1`,
      );
    const before = await state();
    expect(before).toHaveLength(4);
    await db.exec(readFileSync(MIGRATION, "utf8"));
    expect(await state()).toEqual(before);
    for (const row of before) {
      expect(row.prosecdef).toBe(true);
      expect(row.proconfig).toEqual(["search_path=public"]);
      expect(row.anon).toBe(false);
    }
    expect(before.map((r) => [r.fn, r.signed_in, r.service])).toEqual([
      ["account_deletion_check()", true, expect.any(Boolean)],
      ["account_deletion_has_open_case(uuid)", false, expect.any(Boolean)],
      ["admin_close_provider_incident(uuid,text,text)", true, expect.any(Boolean)],
      ["anonymize_account(uuid,boolean)", false, true],
    ]);
  });
});
