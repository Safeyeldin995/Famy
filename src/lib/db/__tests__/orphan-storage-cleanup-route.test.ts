import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { randomUUID } from "node:crypto";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
} from "./booking-lifecycle.harness";
import {
  clearOrphanCleanupApproved,
  grantOrphanStorageTestAccess,
  installTestOrphanManifestGuard,
  syncOrphanCleanupTestExpectationsFromLiveManifest,
} from "./orphan-storage-cleanup.harness";

const { supabaseAdmin } = vi.hoisted(() => ({ supabaseAdmin: {} as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin }));

import { Route } from "@/routes/api.ops.orphan-storage-cleanup";

const G1 = "eeeeeeee-eeee-4eee-8eee-eeeeeeee0001";
const G2 = "eeeeeeee-eeee-4eee-8eee-eeeeeeee0002";
const G3 = "eeeeeeee-eeee-4eee-8eee-eeeeeeee0003";
const OLD_TS = "2026-10-01T00:00:00Z";

let db: PGlite;
let removeCalls = 0;
let failAfterRemoves = 0;
let defaultSupabaseRpc: (fn: string, args?: Record<string, unknown>) => Promise<{
  data: unknown;
  error: { message?: string } | null;
}>;
let defaultSupabaseStorage: {
  from: (bucket: string) => {
    remove: (names: string[]) => Promise<{ data: unknown; error: { message?: string } | null }>;
  };
};

type Handler = (ctx: { request: Request }) => Promise<Response>;
const post = (Route.options.server as unknown as { handlers: { POST: Handler } }).handlers.POST;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
  await grantOrphanStorageTestAccess(db);
  await installTestOrphanManifestGuard(db);

  const run = async (sql: string, params: unknown[]) => {
    const query = () => queryRows<Record<string, unknown>>(db, sql, params);
    return { data: await asServiceRole(db, query), error: null };
  };

  defaultSupabaseRpc = async (fn: string, args: Record<string, unknown> = {}) => {
      if (fn === "claim_orphan_storage_cleanup_ticket") {
        const names = Object.keys(args).map((name, i) => `${name} => $${i + 1}`);
        const res = await run(`SELECT public.${fn}(${names.join()}) AS mode`, Object.values(args));
        return { data: res.data[0]?.mode ?? null, error: null };
      }
      const names = Object.keys(args).map((name, i) => `${name} => $${i + 1}`);
      try {
        const res = await run(
          names.length
            ? `SELECT * FROM public.${fn}(${names.join()})`
            : `SELECT * FROM public.${fn}()`,
          Object.values(args),
        );
        if (
          fn === "orphan_account_storage_manifest" ||
          fn === "orphan_storage_cleanup_approved_manifest" ||
          fn === "orphan_storage_cleanup_check_live_manifest" ||
          fn === "orphan_storage_cleanup_ensure_approved"
        ) {
          return { data: res.data[0], error: null };
        }
        if (fn === "record_orphan_storage_cleanup_result") {
          return { data: null, error: null };
        }
        if (fn === "orphan_storage_cleanup_approved_still_in_storage_count") {
          const countRes = await run(
            `SELECT public.orphan_storage_cleanup_approved_still_in_storage_count()::text AS n`,
            [],
          );
          return { data: Number(countRes.data[0]?.n ?? 0), error: null };
        }
        return { data: res.data, error: null };
      } catch (error) {
        const message = error instanceof Error ? error.message : "rpc_failed";
        return { data: null, error: { message } };
      }
  };

  defaultSupabaseStorage = {
    from: (bucket: string) => ({
      remove: async (names: string[]) => {
        removeCalls += 1;
        if (removeCalls > failAfterRemoves) {
          return { data: null, error: { message: "storage down" } };
        }
        await asServiceRole(db, () =>
          db.query(
            `DELETE FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2::text[])`,
            [bucket, names],
          ),
        );
        return { data: names.map((name) => ({ name })), error: null };
      },
    }),
  };

  Object.assign(supabaseAdmin, {
    rpc: defaultSupabaseRpc,
    storage: defaultSupabaseStorage,
  });
}, 180_000);

afterAll(async () => {
  vi.unstubAllEnvs();
  await db?.close();
});

function ghostId(n: number) {
  return `eeeeeeee-eeee-4eee-8eee-${String(n).padStart(12, "0")}`;
}

async function seedOrphanAvatars(count: number) {
  await clearOrphanCleanupApproved(db);
  await asServiceRole(db, () =>
    db.query(`DELETE FROM storage.objects WHERE bucket_id = 'avatars' AND name LIKE 'eeeeeeee%'`),
  );
  const rows = Array.from({ length: count }, (_, i) => [
    "avatars",
    `${ghostId(i + 1)}/file.jpg`,
  ] as const);
  for (const [bucket, name] of rows) {
    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO storage.objects (bucket_id, name, created_at) VALUES ($1, $2, timestamptz '${OLD_TS}')`,
        [bucket, name],
      ),
    );
  }
  await syncOrphanCleanupTestExpectationsFromLiveManifest(db);
}

async function seedTwoOrphans() {
  await clearOrphanCleanupApproved(db);
  await asServiceRole(db, () =>
    db.query(`DELETE FROM storage.objects WHERE bucket_id = 'avatars' AND name LIKE 'eeeeeeee%'`),
  );
  await asServiceRole(db, () =>
    db.query(
      `INSERT INTO storage.objects (bucket_id, name, created_at) VALUES
        ('avatars', $1, timestamptz '${OLD_TS}'),
        ('avatars', $2, timestamptz '${OLD_TS}')`,
      [`${G1}/one.jpg`, `${G2}/two.jpg`],
    ),
  );
  await syncOrphanCleanupTestExpectationsFromLiveManifest(db);
}

async function deleteResultCount() {
  const rows = await asServiceRole(db, () =>
    queryRows<{ n: string }>(
      db,
      `SELECT count(*)::text AS n FROM public.orphan_storage_cleanup_results WHERE mode = 'delete'`,
    ),
  );
  return Number(rows[0]?.n ?? 0);
}

function restoreSupabaseMocks() {
  Object.assign(supabaseAdmin, {
    rpc: defaultSupabaseRpc,
    storage: defaultSupabaseStorage,
  });
}

async function callWorker(
  ticketMode: "check" | "delete",
  body?: Record<string, unknown>,
  ticketId?: string,
) {
  let ticket = ticketId;
  if (!ticket) {
    const rows = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.orphan_storage_cleanup_tickets (mode) VALUES ($1) RETURNING id`,
      [ticketMode],
    );
    ticket = rows[0]!.id;
  }
  const request = new Request("https://famy.test/api/ops/orphan-storage-cleanup", {
    method: "POST",
    body: JSON.stringify({ ticket, ...body }),
  });
  const res = await post({ request });
  return { status: res.status, body: await res.json() };
}

describe("orphan storage cleanup API route", () => {
  it("check mode never calls remove", async () => {
    await seedTwoOrphans();
    removeCalls = 0;
    failAfterRemoves = 99;
    const run = await callWorker("check");
    expect(run.body.status).toBe("check_ok");
    expect(removeCalls).toBe(0);
  });

  it("401 for unknown, reused, and expired tickets", async () => {
    removeCalls = 0;
    const unknown = await post({
      request: new Request("https://famy.test/api/ops/orphan-storage-cleanup", {
        method: "POST",
        body: JSON.stringify({ ticket: randomUUID() }),
      }),
    });
    expect(unknown.status).toBe(401);

    const tickets = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.orphan_storage_cleanup_tickets (mode) VALUES ('check') RETURNING id`,
    );
    await asServiceRole(db, () =>
      db.query(`SELECT public.claim_orphan_storage_cleanup_ticket($1)`, [tickets[0]!.id]),
    );
    expect((await callWorker("check", undefined, tickets[0]!.id)).status).toBe(401);

    const [expired] = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.orphan_storage_cleanup_tickets (mode, created_at)
       VALUES ('check', now() - interval '5 minutes') RETURNING id`,
    );
    expect((await callWorker("check", undefined, expired!.id)).status).toBe(401);
  });

  it("delete finishes a partial run with the same approved manifest", async () => {
    await seedOrphanAvatars(22);
    removeCalls = 0;
    failAfterRemoves = 1;

    const first = await callWorker("delete");
    expect(first.body.status).toBe("delete_partial");
    expect(first.body.removed_count).toBe(20);

    removeCalls = 0;
    failAfterRemoves = 99;
    const second = await callWorker("delete");
    expect(second.body.status).toBe("delete_complete");
    expect(second.body.total_count).toBe(first.body.total_count);
    expect(second.body.removed_count).toBe(2);

    const left = await asServiceRole(db, () =>
      queryRows<{ n: string }>(
        db,
        `SELECT count(*)::text AS n FROM public.orphan_account_storage_delete_targets()`,
      ),
    );
    expect(left[0]?.n).toBe("0");
  });

  it("check mismatch records counts and removes nothing", async () => {
    await seedTwoOrphans();
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.settings SET value = jsonb_set(value, '{expected_total}', '111')
          WHERE key = 'orphan_storage_cleanup_test'`,
      ),
    );
    removeCalls = 0;
    failAfterRemoves = 99;
    const run = await callWorker("check");
    expect(run.body.status).toBe("count_mismatch");
    expect(run.body.total_count).toBe(2);
    expect(removeCalls).toBe(0);
  });

  it("delete mismatch records counts and removes nothing", async () => {
    await seedTwoOrphans();
    await asServiceRole(db, () =>
      db.query(
        `UPDATE public.settings SET value = jsonb_set(value, '{expected_total}', '111')
          WHERE key = 'orphan_storage_cleanup_test'`,
      ),
    );
    removeCalls = 0;
    failAfterRemoves = 99;
    const run = await callWorker("delete");
    expect(run.body.status).toBe("count_mismatch");
    expect(run.body.total_count).toBe(2);
    expect(removeCalls).toBe(0);
  });

  it("ignores extra request fields (path, bucket, mode)", async () => {
    await seedTwoOrphans();
    removeCalls = 0;
    failAfterRemoves = 99;
    const run = await callWorker("check", {
      path: "avatars/ghost.jpg",
      bucket: "avatars",
      mode: "delete",
    });
    expect(run.body.status).toBe("check_ok");
    expect(removeCalls).toBe(0);
  });

  it("keeps a file that becomes referenced between delete batches", async () => {
    await seedOrphanAvatars(22);
    const G_mid = ghostId(21);
    let removeInvocations = 0;

    Object.assign(supabaseAdmin, {
      storage: {
        from: (bucket: string) => ({
          remove: async (names: string[]) => {
            removeInvocations += 1;
            removeCalls += 1;
            if (removeInvocations === 1) {
              await db.query(`UPDATE public.profiles SET avatar_url = $1 WHERE id = $2`, [
                `${G_mid}/file.jpg`,
                IDS.customer,
              ]);
            }
            if (removeCalls > failAfterRemoves) {
              return { data: null, error: { message: "storage down" } };
            }
            await asServiceRole(db, () =>
              db.query(
                `DELETE FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2::text[])`,
                [bucket, names],
              ),
            );
            return { data: names.map((name) => ({ name })), error: null };
          },
        }),
      },
    });

    removeCalls = 0;
    failAfterRemoves = 99;
    const run = await callWorker("delete");
    expect(run.body.status).toBe("delete_kept_some");
    expect(run.body.removed_count).toBe(21);

    const names = await asServiceRole(db, () =>
      queryRows<{ name: string }>(
        db,
        `SELECT name FROM storage.objects WHERE bucket_id = 'avatars' AND name LIKE 'eeeeeeee%'`,
      ),
    );
    expect(names.map((r) => r.name)).toEqual([`${G_mid}/file.jpg`]);
  });

  it("delete_partial when Storage returns an empty data array without error", async () => {
    await seedTwoOrphans();
    const resultsBefore = await deleteResultCount();
    Object.assign(supabaseAdmin, {
      storage: {
        from: () => ({
          remove: async () => {
            removeCalls += 1;
            return { data: [], error: null };
          },
        }),
      },
    });
    removeCalls = 0;
    const run = await callWorker("delete");
    expect(run.body.status).toBe("delete_partial");
    expect(run.body.removed_count).toBe(0);
    expect(removeCalls).toBe(1);
    expect(await deleteResultCount()).toBe(resultsBefore + 1);
    restoreSupabaseMocks();
  });

  it("delete_partial when Storage confirms only part of a batch", async () => {
    await seedTwoOrphans();
    const resultsBefore = await deleteResultCount();
    Object.assign(supabaseAdmin, {
      storage: {
        from: (bucket: string) => ({
          remove: async (names: string[]) => {
            removeCalls += 1;
            const confirmed = names.slice(0, 1);
            await asServiceRole(db, () =>
              db.query(
                `DELETE FROM storage.objects WHERE bucket_id = $1 AND name = ANY($2::text[])`,
                [bucket, confirmed],
              ),
            );
            return { data: confirmed.map((name) => ({ name })), error: null };
          },
        }),
      },
    });
    removeCalls = 0;
    const run = await callWorker("delete");
    expect(run.body.status).toBe("delete_partial");
    expect(run.body.removed_count).toBe(1);
    expect(removeCalls).toBe(1);
    expect(await deleteResultCount()).toBe(resultsBefore + 1);
    restoreSupabaseMocks();
  });

  it("list_failed when approved still-in-storage count is null or not a whole number", async () => {
    await seedTwoOrphans();
    for (const payload of [null, "not-a-number", 1.5]) {
      Object.assign(supabaseAdmin, {
        rpc: async (fn: string, args?: Record<string, unknown>) => {
          if (fn === "orphan_storage_cleanup_approved_still_in_storage_count") {
            return { data: payload, error: null };
          }
          return defaultSupabaseRpc(fn, args ?? {});
        },
        storage: defaultSupabaseStorage,
      });
      removeCalls = 0;
      failAfterRemoves = 99;
      const run = await callWorker("delete");
      expect(run.status).toBe(500);
      expect(run.body.error).toBe("list_failed");
      expect(run.body.status).not.toBe("delete_complete");
    }
    restoreSupabaseMocks();
  });

  it("does not delete a new orphan or a stored file referenced between runs", async () => {
    await seedTwoOrphans();
    await asServiceRole(db, () =>
      db.query(`SELECT public.orphan_storage_cleanup_ensure_approved()`),
    );

    await asServiceRole(db, () =>
      db.query(
        `INSERT INTO storage.objects (bucket_id, name, created_at)
         VALUES ('avatars', $1, timestamptz '${OLD_TS}')`,
        [`${G3}/new-between-runs.jpg`],
      ),
    );
    await db.query(`UPDATE public.profiles SET avatar_url = $1 WHERE id = $2`, [
      `${G2}/two.jpg`,
      IDS.customer,
    ]);

    removeCalls = 0;
    failAfterRemoves = 99;
    const run = await callWorker("delete");
    expect(run.body.status).toBe("delete_kept_some");
    expect(run.body.removed_count).toBe(1);

    const names = await asServiceRole(db, () =>
      queryRows<{ name: string }>(
        db,
        `SELECT name FROM storage.objects WHERE bucket_id = 'avatars' AND name LIKE 'eeeeeeee%'`,
      ),
    );
    expect(names.map((r) => r.name).sort()).toEqual(
      [`${G2}/two.jpg`, `${G3}/new-between-runs.jpg`].sort(),
    );
  });
});
