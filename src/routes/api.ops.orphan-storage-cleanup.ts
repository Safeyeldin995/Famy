import { createFileRoute } from "@tanstack/react-router";
import { z } from "zod";
import {
  manifestRowFromRpc,
  runOrphanStorageCleanup,
  type OrphanStorageFile,
} from "@/lib/ops/orphanStorageCleanup.server";

/**
 * One-time orphan storage cleanup worker (Issue #1030). Authenticated by a
 * single-use ticket from the database (claim_orphan_storage_cleanup_ticket).
 * Never accepts bucket, path, or mode from the client body.
 */

const BodySchema = z.object({ ticket: z.string().uuid() }).passthrough();

function orphanStorageCleanupBatchSize(): number {
  return Number(process.env.ORPHAN_STORAGE_CLEANUP_BATCH_SIZE ?? 20) || 20;
}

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

        try {
          const listRpc = async (fn: string): Promise<OrphanStorageFile[]> => {
            const { data, error } = await admin.rpc(fn);
            if (error) throw new Error(error.message ?? "list_failed");
            return (data ?? []) as OrphanStorageFile[];
          };

          const summary = await runOrphanStorageCleanup({
            mode,
            batchSize: orphanStorageCleanupBatchSize(),
            checkLiveManifest: async () => {
              const res = await admin.rpc("orphan_storage_cleanup_check_live_manifest");
              if (res.error) throw new Error(res.error.message ?? "check_failed");
              return manifestRowFromRpc(res.data);
            },
            ensureApproved: async () => {
              const res = await admin.rpc("orphan_storage_cleanup_ensure_approved");
              if (res.error) throw new Error(res.error.message ?? "ensure_failed");
              return manifestRowFromRpc(res.data);
            },
            listDeleteTargets: () => listRpc("orphan_account_storage_delete_targets"),
            removeBatch: async (bucket, names) => {
              const { data, error } = await admin.storage.from(bucket).remove(names);
              if (error) {
                console.error("[api.ops.orphan-storage-cleanup] storage_remove_failed", bucket);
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
              if (res.error) throw new Error(res.error.message ?? "record_failed");
            },
          });

          return json({
            ok: summary.status === "check_ok" || summary.status === "delete_complete",
            ...summary,
          });
        } catch (error) {
          const message = error instanceof Error ? error.message.slice(0, 120) : "unknown";
          console.error("[api.ops.orphan-storage-cleanup] failed", message);
          return json({ ok: false, error: "server_error" }, 500);
        }
      },
    },
  },
});
