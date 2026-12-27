export type OrphanStorageFile = { bucket_id: string; name: string };

export type OrphanStorageManifest = {
  avatars_count: number;
  provider_documents_count: number;
  total_count: number;
  digest: string;
};

export type OrphanCleanupStatus =
  | "check_ok"
  | "count_mismatch"
  | "digest_mismatch"
  | "delete_complete"
  | "delete_partial"
  | "server_error";

export type OrphanCleanupSummary = {
  mode: "check" | "delete";
  status: OrphanCleanupStatus;
  avatars_count: number;
  provider_documents_count: number;
  total_count: number;
  removed_count: number;
};

export type RemoveBatchResult = { removed: number; error?: string };

export function manifestRowFromRpc(data: unknown): OrphanStorageManifest {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") {
    throw new Error("manifest_missing");
  }
  const r = row as Record<string, unknown>;
  return {
    avatars_count: Number(r.avatars_count),
    provider_documents_count: Number(r.provider_documents_count),
    total_count: Number(r.total_count),
    digest: String(r.digest),
  };
}

export function statusFromManifestError(message: string): OrphanCleanupStatus {
  if (message.includes("orphan_storage_cleanup_count_mismatch")) return "count_mismatch";
  if (message.includes("orphan_storage_cleanup_digest_mismatch")) return "digest_mismatch";
  return "server_error";
}

export async function runOrphanStorageCleanup(opts: {
  mode: "check" | "delete";
  checkLiveManifest: () => Promise<OrphanStorageManifest>;
  ensureApproved: () => Promise<OrphanStorageManifest>;
  listDeleteTargets: () => Promise<OrphanStorageFile[]>;
  removeBatch: (bucket: string, names: string[]) => Promise<RemoveBatchResult>;
  recordResult: (summary: OrphanCleanupSummary) => Promise<void>;
  batchSize: number;
}): Promise<OrphanCleanupSummary> {
  const record = async (summary: OrphanCleanupSummary) => {
    await opts.recordResult(summary);
  };

  try {
    if (opts.mode === "check") {
      const manifest = await opts.checkLiveManifest();
      const summary: OrphanCleanupSummary = {
        mode: "check",
        status: "check_ok",
        avatars_count: manifest.avatars_count,
        provider_documents_count: manifest.provider_documents_count,
        total_count: manifest.total_count,
        removed_count: 0,
      };
      await record(summary);
      return summary;
    }

    const manifest = await opts.ensureApproved();
    let targets = await opts.listDeleteTargets();
    let removed_count = 0;
    let failed = false;
    const byBucket = groupByBucket(targets);

    for (const [bucket, names] of byBucket) {
      for (let i = 0; i < names.length; i += opts.batchSize) {
        const chunk = names.slice(i, i + opts.batchSize);
        const result = await opts.removeBatch(bucket, chunk);
        if (result.error) {
          failed = true;
          break;
        }
        removed_count += result.removed;
      }
      if (failed) break;
    }

    targets = await opts.listDeleteTargets();
    const complete = !failed && targets.length === 0;

    const summary: OrphanCleanupSummary = {
      mode: "delete",
      avatars_count: manifest.avatars_count,
      provider_documents_count: manifest.provider_documents_count,
      total_count: manifest.total_count,
      removed_count,
      status: complete ? "delete_complete" : "delete_partial",
    };
    await record(summary);
    return summary;
  } catch (error) {
    const message = error instanceof Error ? error.message : "unknown";
    const status = statusFromManifestError(message);
    if (status === "server_error") throw error;
    const summary: OrphanCleanupSummary = {
      mode: opts.mode,
      status,
      avatars_count: 0,
      provider_documents_count: 0,
      total_count: 0,
      removed_count: 0,
    };
    await record(summary);
    return summary;
  }
}

function groupByBucket(files: OrphanStorageFile[]): [string, string[]][] {
  const map = new Map<string, string[]>();
  for (const f of files) {
    const list = map.get(f.bucket_id) ?? [];
    list.push(f.name);
    map.set(f.bucket_id, list);
  }
  return [...map.entries()].map(([bucket, names]) => [
    bucket,
    names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "variant" })),
  ]);
}
