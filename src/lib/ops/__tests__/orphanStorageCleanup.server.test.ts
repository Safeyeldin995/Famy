import { afterEach, describe, expect, it, vi } from "vitest";
import {
  _resetMd5ImplForTests,
  manifestFromFiles,
  runOrphanStorageCleanup,
  verifyProductionManifest,
  type OrphanStorageFile,
} from "../orphanStorageCleanup.server";

const FILES: OrphanStorageFile[] = [
  { bucket_id: "avatars", name: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0001/a.jpg" },
  { bucket_id: "provider-documents", name: "aaaaaaaa-bbbb-4ccc-8ddd-eeeeeeee0002/b.pdf" },
];

const EXPECTED = {
  avatars: 1,
  providerDocuments: 1,
  total: 2,
  md5: manifestFromFiles(FILES).digest,
} as const;

describe("orphanStorageCleanup.server", () => {
  afterEach(() => {
    _resetMd5ImplForTests();
  });

  it("manifest uses C-sort and newline-separated bucket/path lines", () => {
    const manifest = manifestFromFiles([
      { bucket_id: "provider-documents", name: "z/file" },
      { bucket_id: "avatars", name: "a/file" },
    ]);
    expect(manifest.avatars_count).toBe(1);
    expect(manifest.provider_documents_count).toBe(1);
    expect(manifest.total_count).toBe(2);
    expect(manifest.digest).toMatch(/^[a-f0-9]{32}$/);
  });

  it("verifyProductionManifest rejects count or digest mismatch", () => {
    const manifest = manifestFromFiles(FILES);
    expect(
      verifyProductionManifest(
        { ...manifest, digest: "00000000000000000000000000000000" },
        EXPECTED,
      ).ok,
    ).toBe(false);
    expect(verifyProductionManifest({ ...manifest, total_count: 9 }, EXPECTED).ok).toBe(false);
    expect(verifyProductionManifest(manifest, EXPECTED).ok).toBe(true);
  });

  it("check mode never calls remove", async () => {
    const remove = vi.fn();
    const summary = await runOrphanStorageCleanup({
      mode: "check",
      listFiles: async () => FILES,
      listDeleteTargets: async () => FILES,
      lockApprovedList: async () => {},
      removeBatch: remove,
      recordResult: async () => {},
      batchSize: 10,
      expected: EXPECTED,
    });
    expect(summary.status).toBe("check_ok");
    expect(remove).not.toHaveBeenCalled();
  });

  it("count or digest mismatch removes nothing", async () => {
    const remove = vi.fn();
    const summary = await runOrphanStorageCleanup({
      mode: "delete",
      listFiles: async () => FILES,
      listDeleteTargets: async () => FILES,
      lockApprovedList: async () => {},
      removeBatch: remove,
      recordResult: async () => {},
      batchSize: 1,
      expected: { ...EXPECTED, total: 99 },
    });
    expect(summary.status).toBe("count_mismatch");
    expect(remove).not.toHaveBeenCalled();
  });

  it("storage failure in the second batch reports partial and a later run can finish the rest", async () => {
    const remove = vi
      .fn()
      .mockResolvedValueOnce({ removed: 1 })
      .mockResolvedValueOnce({ removed: 0, error: "storage_down" });

    const first = await runOrphanStorageCleanup({
      mode: "delete",
      listFiles: async () => FILES,
      listDeleteTargets: async () => FILES,
      lockApprovedList: async () => {},
      removeBatch: remove,
      recordResult: async () => {},
      batchSize: 1,
      expected: EXPECTED,
    });
    expect(first.status).toBe("delete_partial");
    expect(first.removed_count).toBe(1);

    remove.mockResolvedValue({ removed: 1 });
    const remaining: OrphanStorageFile[] = [FILES[1]!];
    const remainingExpected = {
      avatars: 0,
      providerDocuments: 1,
      total: 1,
      md5: manifestFromFiles(remaining).digest,
    };
    const second = await runOrphanStorageCleanup({
      mode: "delete",
      listFiles: async () => remaining,
      listDeleteTargets: async () => remaining,
      lockApprovedList: async () => {},
      removeBatch: remove,
      recordResult: async () => {},
      batchSize: 1,
      expected: remainingExpected,
    });
    expect(second.status).toBe("delete_complete");
    expect(second.removed_count).toBe(1);
  });
});
