import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  createBookingLifecycleDb,
  queryRows,
  seedLifecycleBooking,
} from "./booking-lifecycle.harness";
import { manifestFromFiles } from "@/lib/ops/orphanStorageCleanup.server";

const { supabaseAdmin, testExpected } = vi.hoisted(() => ({
  supabaseAdmin: {} as Record<string, unknown>,
  testExpected: {
    avatars: 1,
    providerDocuments: 0,
    total: 1,
    md5: "00000000000000000000000000000000",
  },
}));

vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin }));
vi.mock("@/lib/ops/orphanStorageCleanup.server", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/ops/orphanStorageCleanup.server")>();
  return {
    ...actual,
    ORPHAN_STORAGE_PRODUCTION_EXPECTED: testExpected,
    runOrphanStorageCleanup: (opts: Parameters<typeof actual.runOrphanStorageCleanup>[0]) =>
      actual.runOrphanStorageCleanup({ ...opts, expected: testExpected }),
  };
});

import { Route } from "@/routes/api.ops.orphan-storage-cleanup";

const GHOST = "dddddddd-dddd-4ddd-8ddd-dddddddddd01";
const OLD_TS = "2026-10-01T00:00:00Z";

let db: PGlite;
const removed: { bucket: string; names: string[] }[] = [];

type Handler = (ctx: { request: Request }) => Promise<Response>;
const post = (Route.options.server as unknown as { handlers: { POST: Handler } }).handlers.POST;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);

  await asServiceRole(db, async () => {
    await db.query(
      `DELETE FROM storage.objects WHERE bucket_id IN ('avatars', 'provider-documents')`,
    );
    await db.query(
      `INSERT INTO storage.objects (bucket_id, name, created_at)
       VALUES ('avatars', $1, timestamptz '${OLD_TS}')`,
      [`${GHOST}/route-only.jpg`],
    );
    const manifest = await queryRows<{
      avatars_count: string;
      provider_documents_count: string;
      total_count: string;
      digest: string;
    }>(db, `SELECT * FROM public.orphan_account_storage_manifest()`);
    testExpected.avatars = Number(manifest[0]!.avatars_count);
    testExpected.providerDocuments = Number(manifest[0]!.provider_documents_count);
    testExpected.total = Number(manifest[0]!.total_count);
    testExpected.md5 = manifest[0]!.digest;
  });

  const run = async (sql: string, params: unknown[]) => {
    const query = () => queryRows<Record<string, unknown>>(db, sql, params);
    return { data: await asServiceRole(db, query), error: null };
  };

  Object.assign(supabaseAdmin, {
    rpc: async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "claim_orphan_storage_cleanup_ticket") {
        const names = Object.keys(args).map((name, i) => `${name} => $${i + 1}`);
        const res = await run(`SELECT public.${fn}(${names.join()}) AS mode`, Object.values(args));
        return { data: res.data[0]?.mode ?? null, error: null };
      }
      if (fn === "record_orphan_storage_cleanup_result") return { data: null, error: null };
      if (fn === "lock_orphan_storage_cleanup_approved") {
        await run(`SELECT public.lock_orphan_storage_cleanup_approved()`, []);
        return { data: null, error: null };
      }
      const names = Object.keys(args).map((name, i) => `${name} => $${i + 1}`);
      const res = await run(`SELECT * FROM public.${fn}(${names.join()})`, Object.values(args));
      return { data: res.data, error: null };
    },
    storage: {
      from: (bucket: string) => ({
        remove: async (names: string[]) => {
          removed.push({ bucket, names: [...names] });
          return { data: names.map((name) => ({ name })), error: null };
        },
      }),
    },
  });
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function callWorker(
  body?: Record<string, unknown>,
  ticketMode: "check" | "delete" = "check",
) {
  const [ticket] = await queryRows<{ id: string }>(
    db,
    `INSERT INTO public.orphan_storage_cleanup_tickets (mode) VALUES ($1) RETURNING id`,
    [ticketMode],
  );
  const request = new Request("https://famy.test/api/ops/orphan-storage-cleanup", {
    method: "POST",
    body: JSON.stringify({ ticket: ticket!.id, ...body }),
  });
  const res = await post({ request });
  return { status: res.status, body: await res.json() };
}

describe("orphan storage cleanup API route", () => {
  it("check mode never calls remove", async () => {
    removed.length = 0;
    const run = await callWorker(undefined, "check");
    expect(run.status).toBe(200);
    expect(run.body).toMatchObject({ status: "check_ok", removed_count: 0 });
    expect(removed).toHaveLength(0);
  });

  it("401 for unknown or reused tickets", async () => {
    removed.length = 0;
    const unknown = await post({
      request: new Request("https://famy.test/api/ops/orphan-storage-cleanup", {
        method: "POST",
        body: JSON.stringify({ ticket: randomUUID() }),
      }),
    });
    expect(unknown.status).toBe(401);
    expect(removed).toHaveLength(0);

    const tickets = await asServiceRole(db, () =>
      queryRows<{ id: string }>(
        db,
        `INSERT INTO public.orphan_storage_cleanup_tickets (mode) VALUES ('check') RETURNING id`,
      ),
    );
    await asServiceRole(db, () =>
      db.query(`SELECT public.claim_orphan_storage_cleanup_ticket($1)`, [tickets[0]!.id]),
    );
    const reused = await post({
      request: new Request("https://famy.test/api/ops/orphan-storage-cleanup", {
        method: "POST",
        body: JSON.stringify({ ticket: tickets[0]!.id }),
      }),
    });
    expect(reused.status).toBe(401);
  });

  it("ignores forged path, bucket and mode fields", async () => {
    removed.length = 0;
    const run = await callWorker({ mode: "delete", bucket: "avatars", path: "x" }, "check");
    expect(run.body.mode).toBe("check");
    expect(removed).toHaveLength(0);
  });

  it("digest mismatch deletes nothing", async () => {
    removed.length = 0;
    testExpected.md5 = "00000000000000000000000000000000";
    const run = await callWorker(undefined, "delete");
    expect(run.body.status).toBe("digest_mismatch");
    expect(removed).toHaveLength(0);
  });
});
