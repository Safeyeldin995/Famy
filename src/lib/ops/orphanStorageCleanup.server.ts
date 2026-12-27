import { createHash } from "node:crypto";

export type OrphanStorageExpected = {
  avatars: number;
  providerDocuments: number;
  total: number;
  md5: string;
};

/** Production manifest from Issue #1030; mismatch aborts any delete run. */
export const ORPHAN_STORAGE_PRODUCTION_EXPECTED: OrphanStorageExpected = {
  avatars: 60,
  providerDocuments: 52,
  total: 112,
  md5: "0ac4d646bed9c3489f5812b67f778fe5",
};

export type OrphanStorageFile = { bucket_id: string; name: string };

export type OrphanStorageManifest = {
  avatars_count: number;
  provider_documents_count: number;
  total_count: number;
  digest: string;
};

export function manifestFromFiles(files: OrphanStorageFile[]): OrphanStorageManifest {
  const avatars_count = files.filter((f) => f.bucket_id === "avatars").length;
  const provider_documents_count = files.filter((f) => f.bucket_id === "provider-documents").length;
  const lines = files
    .map((f) => `${f.bucket_id}/${f.name}`)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "variant" }));
  const digest = md5Hex(lines.join("\n"));
  return {
    avatars_count,
    provider_documents_count,
    total_count: files.length,
    digest,
  };
}

export type ManifestCheck =
  | { ok: true; manifest: OrphanStorageManifest }
  | { ok: false; reason: "count_mismatch" | "digest_mismatch"; manifest: OrphanStorageManifest };

export function verifyProductionManifest(
  manifest: OrphanStorageManifest,
  expected: OrphanStorageExpected = ORPHAN_STORAGE_PRODUCTION_EXPECTED,
): ManifestCheck {
  if (
    manifest.total_count !== expected.total ||
    manifest.avatars_count !== expected.avatars ||
    manifest.provider_documents_count !== expected.providerDocuments
  ) {
    return { ok: false, reason: "count_mismatch", manifest };
  }
  if (manifest.digest !== expected.md5) {
    return { ok: false, reason: "digest_mismatch", manifest };
  }
  return { ok: true, manifest };
}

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

export async function runOrphanStorageCleanup(opts: {
  mode: "check" | "delete";
  listFiles: () => Promise<OrphanStorageFile[]>;
  listDeleteTargets: () => Promise<OrphanStorageFile[]>;
  lockApprovedList: () => Promise<void>;
  removeBatch: (bucket: string, names: string[]) => Promise<RemoveBatchResult>;
  recordResult: (summary: OrphanCleanupSummary) => Promise<void>;
  batchSize: number;
  expected?: OrphanStorageExpected;
}): Promise<OrphanCleanupSummary> {
  const expected = opts.expected ?? ORPHAN_STORAGE_PRODUCTION_EXPECTED;
  const list = await opts.listFiles();
  const manifest = manifestFromFiles(list);
  const verified = verifyProductionManifest(manifest, expected);

  const base = {
    mode: opts.mode,
    avatars_count: manifest.avatars_count,
    provider_documents_count: manifest.provider_documents_count,
    total_count: manifest.total_count,
    removed_count: 0,
  };

  if (!verified.ok) {
    const summary: OrphanCleanupSummary = {
      ...base,
      status: verified.reason,
    };
    await opts.recordResult(summary);
    return summary;
  }

  if (opts.mode === "check") {
    const summary: OrphanCleanupSummary = { ...base, status: "check_ok" };
    await opts.recordResult(summary);
    return summary;
  }

  await opts.lockApprovedList();
  let targets = await opts.listDeleteTargets();
  targets = await opts.listDeleteTargets();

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

  const summary: OrphanCleanupSummary = {
    ...base,
    removed_count,
    status: failed ? "delete_partial" : "delete_complete",
  };
  await opts.recordResult(summary);
  return summary;
}

function groupByBucket(files: OrphanStorageFile[]): [string, string[]][] {
  const map = new Map<string, string[]>();
  for (const f of files) {
    const list = map.get(f.bucket_id) ?? [];
    list.push(f.name);
    map.set(f.bucket_id, list);
  }
  return [...map.entries()].map(([bucket, names]) => [bucket, names.sort()]);
}

function md5Hex(text: string): string {
  return createMd5Hex(text);
}

/** Isolated for tests that stub hashing. */
let createMd5Hex = (text: string): string => createHash("md5").update(text, "utf8").digest("hex");

export function _setMd5ImplForTests(fn: (text: string) => string): void {
  createMd5Hex = fn;
}

export function _resetMd5ImplForTests(): void {
  createMd5Hex = (text: string) => createHash("md5").update(text, "utf8").digest("hex");
}
