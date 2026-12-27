import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  manifestRowFromRpc,
  OrphanManifestMismatchError,
  ORPHAN_STORAGE_CLEANUP_BATCH_SIZE,
  runOrphanStorageCleanup,
  statusFromManifestSqlError,
  type OrphanStorageFile,
  type OrphanStorageManifest,
} from "@/lib/ops/orphanStorageCleanup.server";

/**
 * One-time orphan storage cleanup worker (Issue #1030). Authenticated by a
 * single-use ticket from the database (claim_orphan_storage_cleanup_ticket).
 * Never accepts bucket, path, or mode from the client body.
 */

const BodySchema = z.object({ ticket: z.string().uuid() }).passthrough();

const RPC_ERROR_CODES = new Set(["list_failed", "record_failed", "server_error"]);

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}

type RpcClient = {
  rpc: (
    fn: string,
    args?: Record<string, unknown>,
  ) => Promise<{ data: unknown; error: { message?: string } | null }>;
};

export const Route = createFileRoute("/api/ops/orphan-storage-cleanup")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        let parsed: z.infer<typeof BodySchema>;
        try {
          parsed = BodySchema.parse(await request.json());
        } catch {
          return json({ ok: false, error: "invalid_request" }, 400);
        }

        const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
        const admin = supabaseAdmin as unknown as RpcClient & {
          storage: {
            from: (bucket: string) => {
              remove: (
                paths: string[],
              ) => Promise<{ data: unknown; error: { message?: string } | null }>;
            };
          };
        };

        const claim = await admin.rpc("claim_orphan_storage_cleanup_ticket", {
          p_ticket: parsed.ticket,
        });
        if (claim.error) return json({ ok: false, error: "server_error" }, 500);
        const mode = claim.data;
        if (mode !== "check" && mode !== "delete") {
          return json({ ok: false, error: "unauthorized" }, 401);
        }

        const readLiveManifest = async (): Promise<OrphanStorageManifest> => {
          const res = await admin.rpc("orphan_account_storage_manifest");
          if (res.error) throw new Error("list_failed");
          return manifestRowFromRpc(res.data);
        };

        const manifestForMismatch = async (): Promise<OrphanStorageManifest> => {
          const approved = await admin.rpc("orphan_storage_cleanup_approved_manifest");
          if (!approved.error) {
            const m = manifestRowFromRpc(approved.data);
            if (m.total_count > 0) return m;
          }
          return readLiveManifest();
        };

        try {
          const listRpc = async (fn: string): Promise<OrphanStorageFile[]> => {
            const { data, error } = await admin.rpc(fn);
            if (error) throw new Error("list_failed");
            return (data ?? []) as OrphanStorageFile[];
          };

          const summary = await runOrphanStorageCleanup({
            mode,
            batchSize: ORPHAN_STORAGE_CLEANUP_BATCH_SIZE,
            checkLiveManifest: async () => {
              const live = await readLiveManifest();
              const res = await admin.rpc("orphan_storage_cleanup_check_live_manifest");
              if (res.error) {
                const st = statusFromManifestSqlError(res.error.message ?? "");
                if (st) throw new OrphanManifestMismatchError(st, live);
                throw new Error("list_failed");
              }
              return live;
            },
            ensureApproved: async () => {
              const res = await admin.rpc("orphan_storage_cleanup_ensure_approved");
              if (res.error) {
                const st = statusFromManifestSqlError(res.error.message ?? "");
                if (st) throw new OrphanManifestMismatchError(st, await manifestForMismatch());
                throw new Error("server_error");
              }
              return manifestRowFromRpc(res.data);
            },
            listDeleteTargets: () => listRpc("orphan_account_storage_delete_targets"),
            countApprovedStillInStorage: async () => {
              const res = await admin.rpc("orphan_storage_cleanup_approved_still_in_storage_count");
              if (res.error) throw new Error("list_failed");
              const raw = res.data;
              if (raw == null) return 0;
              if (typeof raw === "number") return raw;
              if (typeof raw === "string") return Number(raw);
              const row = Array.isArray(raw) ? raw[0] : raw;
              if (row && typeof row === "object") {
                const v = Object.values(row as Record<string, unknown>)[0];
                return Number(v ?? 0);
              }
              return Number(raw);
            },
            removeBatch: async (bucket, names) => {
              const { data, error } = await admin.storage.from(bucket).remove(names);
              if (error) {
                console.error("[api.ops.orphan-storage-cleanup] storage_remove_failed");
                return { removed: 0, error: "storage_remove_failed" };
              }
              if (!Array.isArray(data)) {
                return { removed: 0, error: "storage_remove_invalid_response" };
              }
              return { removed: data.length };
            },
            recordResult: async (result) => {
              const res = await admin.rpc("record_orphan_storage_cleanup_result", {
                p_mode: result.mode,
                p_status: result.status,
                p_avatars_count: result.avatars_count,
                p_provider_documents_count: result.provider_documents_count,
                p_total_count: result.total_count,
                p_removed_count: result.removed_count,
              });
              if (res.error) throw new Error("record_failed");
            },
          });

          return json({
            ok: summary.status === "check_ok" || summary.status === "delete_complete",
            ...summary,
          });
        } catch (error) {
          const code =
            error instanceof Error && RPC_ERROR_CODES.has(error.message)
              ? error.message
              : "server_error";
          console.error("[api.ops.orphan-storage-cleanup]", code);
          return json({ ok: false, error: code }, 500);
        }
      },
    },
  },
});