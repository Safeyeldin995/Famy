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

// 20261130210000_r5_web_leads_hidden_tutor.sql: «بلغني» leads (#727) and
// providers hidden from public discovery (the PO's test tutor).

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function leadCount(phone: string): Promise<number> {
  const rows = await queryRows<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM public.app_launch_leads WHERE phone = $1`,
    [phone],
  );
  return Number(rows[0]?.n ?? 0);
}

describe("#727 «بلغني» leads", () => {
  it("lets a guest leave a mobile number, normalised, once per door", async () => {
    const first = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('+20 100 123 4567', 'other', 'babysitting', 'منى', 'ar')`,
    );
    expect(first.ok, first.error).toBe(true);
    expect(await leadCount("01001234567")).toBe(1);

    const again = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('٠١٠٠١٢٣٤٥٦٧', 'other', 'babysitting', NULL, 'ar')`,
    );
    expect(again.ok, again.error).toBe(true);
    expect(await leadCount("01001234567")).toBe(1);

    const otherDoor = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('01001234567', 'other', 'music', NULL, 'ar')`,
    );
    expect(otherDoor.ok, otherDoor.error).toBe(true);
    expect(await leadCount("01001234567")).toBe(2);
  });

  it("refuses a bad phone, door or area", async () => {
    const phone = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('0123', 'other', 'babysitting', NULL, 'ar')`,
    );
    expect(phone.ok).toBe(false);
    expect(phone.error).toContain("LEAD_INVALID_PHONE");
    const door = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('01001234568', 'other', 'cleaning', NULL, 'ar')`,
    );
    expect(door.error).toContain("LEAD_INVALID_DOOR");
    const area = await tryAsAnon(
      db,
      `SELECT public.submit_app_launch_lead('01001234568', 'Nowhere', 'music', NULL, 'ar')`,
    );
    expect(area.error).toContain("LEAD_INVALID_AREA");
  });

  it("keeps the table closed to guests and customers, open to admins", async () => {
    const anonRead = await tryAsAnon(db, `SELECT * FROM public.app_launch_leads`);
    expect(anonRead.ok).toBe(false);
    const anonInsert = await tryAsAnon(
      db,
      `INSERT INTO public.app_launch_leads (phone, area, door) VALUES ('01001234569', 'other', 'music')`,
    );
    expect(anonInsert.ok).toBe(false);

    const customerRead = await tryAsUser(
      db,
      IDS.customer,
      `SELECT id FROM public.app_launch_leads`,
    );
    expect(customerRead.ok, customerRead.error).toBe(true);
    expect(customerRead.rows).toHaveLength(0);

    const adminRead = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT id::text FROM public.app_launch_leads WHERE phone = '01001234567' AND door = 'babysitting'`,
    );
    expect(adminRead.ok, adminRead.error).toBe(true);
    const leadId = String(adminRead.rows?.[0]?.id);

    const customerMark = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.admin_set_app_launch_lead_contacted($1::uuid, true)`,
      [leadId],
    );
    expect(customerMark.ok).toBe(false);

    const adminMark = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_set_app_launch_lead_contacted($1::uuid, true)`,
      [leadId],
    );
    expect(adminMark.ok, adminMark.error).toBe(true);
    const rows = await queryRows<{ contacted_by: string | null }>(
      db,
      `SELECT contacted_by::text FROM public.app_launch_leads WHERE id = $1`,
      [leadId],
    );
    expect(rows[0]?.contacted_by).toBe(IDS.adminUser);
  });
});

describe("providers hidden from public discovery", () => {
  it("hides a flagged provider from guests and customers, not from the provider or admins", async () => {
    await db.query(`UPDATE public.providers SET hidden_from_public = true WHERE id = $1`, [
      IDS.provider,
    ]);
    const check = `SELECT public.provider_hidden_from_discovery('${IDS.provider}'::uuid) AS hidden`;

    const asSuper = await queryRows<{ hidden: boolean }>(db, check);
    expect(asSuper[0]?.hidden).toBe(true);

    // The helper is only callable from the listing functions (definer), so read it
    // here as the owner with each viewer's JWT.
    const asViewer = async (userId: string) => {
      await db.exec("BEGIN");
      await db.query("SELECT set_config('request.jwt.claim.sub', $1, true)", [userId]);
      const rows = await queryRows<{ hidden: boolean }>(db, check);
      await db.exec("ROLLBACK");
      return rows[0]?.hidden;
    };
    expect(await asViewer(IDS.customer)).toBe(true);
    expect(await asViewer(IDS.providerUser)).toBe(false);
    expect(await asViewer(IDS.adminUser)).toBe(false);

    const direct = await tryAsUser(db, IDS.customer, check);
    expect(direct.ok).toBe(false);

    await db.query(`UPDATE public.providers SET hidden_from_public = false WHERE id = $1`, [
      IDS.provider,
    ]);
  });

  it("skips hidden providers in every listing and matching function", async () => {
    for (const fn of [
      "public.guest_search_online_tutors(uuid)",
      "public.guest_search_marketplace_providers(uuid,uuid)",
      "public.search_marketplace_providers(uuid,uuid,text)",
      "public.match_tutors_for_student(uuid,uuid,uuid,uuid,text,uuid,text)",
    ]) {
      const rows = await queryRows<{ def: string }>(
        db,
        `SELECT pg_get_functiondef($1::regprocedure) AS def`,
        [fn],
      );
      expect(rows[0]?.def, fn).toContain("provider_hidden_from_discovery");
    }
  });

  it("only lets admins change the flag", async () => {
    const own = await tryAsUser(
      db,
      IDS.providerUser,
      `UPDATE public.providers SET hidden_from_public = true WHERE id = '${IDS.provider}' RETURNING id`,
    );
    // Refused by the guard (or by RLS before it), never applied.
    if (own.ok) expect(own.rows ?? []).toHaveLength(0);
    else expect(own.error).toContain("PROVIDER_HIDDEN_ADMIN_ONLY");
    const rows = await queryRows<{ hidden: boolean }>(
      db,
      `SELECT hidden_from_public AS hidden FROM public.providers WHERE id = $1`,
      [IDS.provider],
    );
    expect(rows[0]?.hidden).toBe(false);
  });
});
