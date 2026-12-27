export type OrphanStorageFile = { bucket_id: string; name: string };

export type OrphanStorageManifest = {
  avatars_count: number;
  provider_documents_count: number;
  total_count: number;
  digest: string;
};

export const ORPHAN_STORAGE_CLEANUP_BATCH_SIZE = 20;

export type OrphanCleanupStatus =
  | "check_ok"
  | "count_mismatch"
  | "digest_mismatch"
  | "delete_complete"
  | "delete_kept_some"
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

export class OrphanManifestMismatchError extends Error {
  readonly status: "count_mismatch" | "digest_mismatch";
  readonly manifest: OrphanStorageManifest;

  constructor(status: "count_mismatch" | "digest_mismatch", manifest: OrphanStorageManifest) {
    super(status);
    this.status = status;
    this.manifest = manifest;
  }
}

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

export function statusFromManifestSqlError(message: string): "count_mismatch" | "digest_mismatch" | null {
  if (message.includes("orphan_storage_cleanup_count_mismatch")) return "count_mismatch";
  if (message.includes("orphan_storage_cleanup_digest_mismatch")) return "digest_mismatch";
  return null;
}

/** Whole non-negative integer only; otherwise throws `list_failed`. */
export function parseApprovedStillInStorageCount(raw: unknown): number {
  if (raw == null) throw new Error("list_failed");

  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 0) throw new Error("list_failed");
    return raw;
  }

  if (typeof raw === "string") {
    const t = raw.trim();
    if (!/^\d+$/.test(t)) throw new Error("list_failed");
    return Number(t);
  }

  if (typeof raw === "object") {
    const row = Array.isArray(raw) ? raw[0] : raw;
    if (!row || typeof row !== "object") throw new Error("list_failed");
    const v = Object.values(row as Record<string, unknown>)[0];
    return parseApprovedStillInStorageCount(v);
  }

  throw new Error("list_failed");
}

export async function runOrphanStorageCleanup(opts: {
  mode: "check" | "delete";
  checkLiveManifest: () => Promise<OrphanStorageManifest>;
  ensureApproved: () => Promise<OrphanStorageManifest>;
  listDeleteTargets: () => Promise<OrphanStorageFile[]>;
  countApprovedStillInStorage: () => Promise<number>;
  removeBatch: (bucket: string, names: string[]) => Promise<RemoveBatchResult>;
  recordResult: (summary: OrphanCleanupSummary) => Promise<void>;
  batchSize?: number;
}): Promise<OrphanCleanupSummary> {
  const batchSize = opts.batchSize ?? ORPHAN_STORAGE_CLEANUP_BATCH_SIZE;
  const record = async (summary: OrphanCleanupSummary) => {
    await opts.recordResult(summary);
  };

  const summaryFromManifest = (
    mode: "check" | "delete",
    status: OrphanCleanupStatus,
    manifest: OrphanStorageManifest,
    removed_count = 0,
  ): OrphanCleanupSummary => ({
    mode,
    status,
    avatars_count: manifest.avatars_count,
    provider_documents_count: manifest.provider_documents_count,
    total_count: manifest.total_count,
    removed_count,
  });

  try {
    if (opts.mode === "check") {
      const manifest = await opts.checkLiveManifest();
      const summary = summaryFromManifest("check", "check_ok", manifest);
      await record(summary);
      return summary;
    }

    const manifest = await opts.ensureApproved();
    let removed_count = 0;
    let failed = false;

    while (!failed) {
      const live = await opts.listDeleteTargets();
      if (live.length === 0) break;

      const batch = sortOrphanFiles(live).slice(0, batchSize);
      const byBucket = groupByBucket(batch);
      const liveKeys = new Set(live.map((f) => fileKey(f)));

      for (const [bucket, names] of byBucket) {
        const toRemove = names.filter((name) => liveKeys.has(fileKey({ bucket_id: bucket, name })));
        if (toRemove.length === 0) continue;
        const result = await opts.removeBatch(bucket, toRemove);
        if (result.error) {
          failed = true;
          break;
        }
        removed_count += result.removed;
        if (result.removed < toRemove.length) {
          failed = true;
          break;
        }
      }
      if (failed) break;
    }

    const remainingTargets = await opts.listDeleteTargets();
    const keptInStorage = await opts.countApprovedStillInStorage();
    let status: OrphanCleanupStatus;
    if (failed || remainingTargets.length > 0) {
      status = "delete_partial";
    } else if (keptInStorage > 0) {
      status = "delete_kept_some";
    } else {
      status = "delete_complete";
    }

    const summary = summaryFromManifest("delete", status, manifest, removed_count);
    await record(summary);
    return summary;
  } catch (error) {
    if (error instanceof OrphanManifestMismatchError) {
      const summary = summaryFromManifest(opts.mode, error.status, error.manifest);
      await record(summary);
      return summary;
    }
    throw error;
  }
}

function fileKey(f: OrphanStorageFile): string {
  return `${f.bucket_id}\0${f.name}`;
}

function sortOrphanFiles(files: OrphanStorageFile[]): OrphanStorageFile[] {
  return [...files].sort((a, b) => {
    const bk = a.bucket_id.localeCompare(b.bucket_id, "en", { sensitivity: "variant" });
    if (bk !== 0) return bk;
    return a.name.localeCompare(b.name, "en", { sensitivity: "variant" });
  });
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