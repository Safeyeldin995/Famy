/**
 * Open provider incidents on «بلاغات المحتوى» match the provider_incidents badge (#1002).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db, { status: "confirmed" });
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function incidentCount(): Promise<number> {
  const r = await tryAsUser(
    db,
    IDS.adminUser,
    `SELECT item_count::int AS n FROM public.admin_work_queue_counts() WHERE queue = 'provider_incidents'`,
  );
  expect(r.error).toBeUndefined();
  return (r.rows?.[0] as { n: number }).n;
}

async function listCount(): Promise<number> {
  const rows = await queryRows<{ n: number }>(
    db,
    `SELECT count(*)::int AS n FROM public.provider_incidents WHERE status IN ('open', 'investigating')`,
  );
  return rows[0]?.n ?? 0;
}

async function allCounts(): Promise<Record<string, number>> {
  const r = await tryAsUser(
    db,
    IDS.adminUser,
    `SELECT queue, item_count::int AS n FROM public.admin_work_queue_counts()`,
  );
  expect(r.error).toBeUndefined();
  return Object.fromEntries((r.rows as { queue: string; n: number }[]).map((x) => [x.queue, x.n]));
}

const insertIncident = (id: string, status: string) =>
  asServiceRole(db, () =>
    queryRows(
      db,
      `INSERT INTO public.provider_incidents (id, provider_id, booking_id, reported_by, kind, severity, status, description)
       VALUES ($1, $2, NULL, $3, 'safety', 'low', $4, 'local test')`,
      [id, IDS.provider, IDS.customer, status],
    ),
  );

describe("provider incidents menu badge", () => {
  it("counts open and investigating rows, not closed ones", async () => {
    expect(await incidentCount()).toBe(await listCount());

    const before = await allCounts();
    const openId = "00000000-0000-0000-0000-000000000901";
    const closedId = "00000000-0000-0000-0000-000000000902";
    await insertIncident(openId, "open");
    await insertIncident(closedId, "resolved");

    expect(await incidentCount()).toBe((before.provider_incidents ?? 0) + 1);
    expect(await incidentCount()).toBe(await listCount());

    const after = await allCounts();
    for (const key of Object.keys(before)) {
      if (key === "provider_incidents") continue;
      expect(after[key], `${key} unchanged`).toBe(before[key]);
    }
  });
});