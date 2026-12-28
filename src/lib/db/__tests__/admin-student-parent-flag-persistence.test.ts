/**
 * Issue #1040 / migration 20261228210000_admin_student_parent_flag_persistence.sql:
 * «not my child» reports stay in the admin count and list until an admin revokes the link;
 * student-removed links keep the 30-day window only when a parent account existed.
 */
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  tryAsAnon,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { grantAdminOnlyRole } from "./migration-replay.harness";

const PARENT_ID = "00000000-0000-0000-0000-00000000c201";
const STRANGER_ID = "00000000-0000-0000-0000-00000000c203";

let db: PGlite;

async function seedProfile(userId: string, name: string, dobYears: number) {
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES ('${userId}', '{"signup_role":"customer"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;
    INSERT INTO public.user_roles (user_id, role) VALUES ('${userId}', 'customer') ON CONFLICT DO NOTHING;
    UPDATE public.profiles SET
      full_name = '${name}',
      date_of_birth = (CURRENT_DATE - interval '${dobYears} years')::date
    WHERE id = '${userId}';
  `);
}

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await db.exec(`
    INSERT INTO auth.users (id, raw_user_meta_data) VALUES
      ('${IDS.adminUser}', '{"signup_role":"customer"}'::jsonb)
    ON CONFLICT (id) DO NOTHING;
  `);
  await grantAdminOnlyRole(db, IDS.adminUser);
  await seedProfile(PARENT_ID, "Flag Parent", 40);
  await seedProfile(STRANGER_ID, "Stranger", 30);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function flagCount(): Promise<number> {
  const res = await tryAsUser(
    db,
    IDS.adminUser,
    `SELECT public.admin_student_parent_flag_count() AS n`,
  );
  expect(res.error).toBeUndefined();
  return Number(res.rows?.[0]?.n);
}

async function firstListedLinkId(): Promise<string | null> {
  const res = await tryAsUser(
    db,
    IDS.adminUser,
    `SELECT (public.admin_list_student_links(NULL, NULL) -> 0 ->> 'link_id') AS link_id`,
  );
  expect(res.error).toBeUndefined();
  return (res.rows?.[0]?.link_id as string | null) ?? null;
}

describe("admin student parent flag persistence (#1040)", () => {
  it("refuses non-admin users and anon on both admin RPCs", async () => {
    for (const sql of [
      `SELECT public.admin_student_parent_flag_count()`,
      `SELECT public.admin_list_student_links(NULL, NULL)`,
    ]) {
      const denied = await tryAsUser(db, STRANGER_ID, sql);
      expect(denied.ok).toBe(false);
      expect(denied.error).toMatch(/Admin access required/);
      const anon = await tryAsAnon(db, sql);
      expect(anon.ok).toBe(false);
    }
  });

  it("counts a report flagged 45 days ago and lists it first above 200 newer links", async () => {
    const flaggedStudent = "00000000-0000-4000-8000-000000000001";
    const flaggedLinkId = randomUUID();
    await seedProfile(flaggedStudent, "Old Flag Student", 15);

    await db.exec(`
      INSERT INTO auth.users (id)
      SELECT ('00000000-0000-4000-8001-' || lpad(gs::text, 12, '0'))::uuid
      FROM generate_series(1, 210) gs
      ON CONFLICT (id) DO NOTHING;
      INSERT INTO public.user_roles (user_id, role)
      SELECT ('00000000-0000-4000-8001-' || lpad(gs::text, 12, '0'))::uuid, 'customer'
      FROM generate_series(1, 210) gs
      ON CONFLICT DO NOTHING;
    `);
    await asServiceRole(db, async () => {
      await db.exec(`
        INSERT INTO public.student_parent_links (
          id, student_id, parent_id, requested_parent_phone, parent_email, status,
          requested_at, decided_at
        ) VALUES (
          '${flaggedLinkId}', '${flaggedStudent}', '${PARENT_ID}', '201088880001', 'old.flag@example.com',
          'flagged_not_my_child', now() - interval '45 days', now() - interval '45 days'
        );
        INSERT INTO public.student_parent_links (
          student_id, requested_parent_phone, parent_email, status, requested_at
        )
        SELECT
          ('00000000-0000-4000-8001-' || lpad(gs::text, 12, '0'))::uuid,
          '2010888' || lpad(gs::text, 5, '0'),
          'filler' || gs || '@example.com',
          'revoked',
          now() - interval '1 hour' + (gs || ' seconds')::interval
        FROM generate_series(1, 210) gs;
      `);
    });

    const beforeRevoke = await flagCount();
    expect(beforeRevoke).toBeGreaterThanOrEqual(1);
    expect(await firstListedLinkId()).toBe(flaggedLinkId);

    const revoked = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_revoke_student_link($1::uuid, $2) AS payload`,
      [flaggedLinkId, "Confirmed not a guardian"],
    );
    expect(revoked.error).toBeUndefined();
    const afterRevoke = await flagCount();
    expect(afterRevoke).toBe(beforeRevoke - 1);
  });

  it("counts student-removed links with a parent only inside 30 days", async () => {
    const recentStudent = "00000000-0000-4000-8000-000000000002";
    const oldStudent = "00000000-0000-4000-8000-000000000003";
    const noParentStudent = "00000000-0000-4000-8000-000000000004";
    await seedProfile(recentStudent, "Recent Remove", 15);
    await seedProfile(oldStudent, "Old Remove", 15);
    await seedProfile(noParentStudent, "No Parent Remove", 15);

    const baseline = await flagCount();

    await asServiceRole(db, async () => {
      await db.exec(`
        INSERT INTO public.student_parent_links (
          student_id, parent_id, requested_parent_phone, parent_email, status,
          revoked_by, requested_at, decided_at
        ) VALUES
        ('${recentStudent}', '${PARENT_ID}', '201077770001', 'recent@example.com', 'revoked', 'student',
         now() - interval '20 days', now() - interval '10 days'),
        ('${oldStudent}', '${PARENT_ID}', '201077770002', 'old@example.com', 'revoked', 'student',
         now() - interval '60 days', now() - interval '45 days'),
        ('${noParentStudent}', NULL, '201077770003', 'noparent@example.com', 'revoked', 'student',
         now() - interval '20 days', now() - interval '10 days');
      `);
    });

    const after = await flagCount();
    expect(after - baseline).toBe(1);
  });
});
