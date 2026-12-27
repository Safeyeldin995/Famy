import { describe, expect, it, vi } from "vitest";
import {
  OrphanManifestMismatchError,
  runOrphanStorageCleanup,
  type OrphanStorageFile,
} from "../orphanStorageCleanup.server";

const MANIFEST = {
  avatars_count: 2,
  provider_documents_count: 0,
  total_count: 2,
  digest: "abc",
};

const FILES: OrphanStorageFile[] = [
  { bucket_id: "avatars", name: "a/1.jpg" },
  { bucket_id: "avatars", name: "a/2.jpg" },
];

describe("orphanStorageCleanup.server", () => {
  it("check mode never calls remove", async () => {
    const remove = vi.fn();
    const summary = await runOrphanStorageCleanup({
      mode: "check",
      batchSize: 1,
      checkLiveManifest: async () => MANIFEST,
      ensureApproved: async () => MANIFEST,
      listDeleteTargets: async () => FILES,
      removeBatch: remove,
      recordResult: async () => {},
    });
    expect(summary.status).toBe("check_ok");
    expect(remove).not.toHaveBeenCalled();
  });

  it("manifest mismatch records status and does not delete", async () => {
    const remove = vi.fn();
    const summary = await runOrphanStorageCleanup({
      mode: "delete",
      batchSize: 1,
      checkLiveManifest: async () => MANIFEST,
      ensureApproved: async () => {
        throw new OrphanManifestMismatchError("count_mismatch", {
          ...MANIFEST,
          total_count: 99,
        });
      },
      listDeleteTargets: async () => FILES,
      removeBatch: remove,
      recordResult: async () => {},
    });
    expect(summary.status).toBe("count_mismatch");
    expect(summary.total_count).toBe(99);
    expect(remove).not.toHaveBeenCalled();
  });

  it("fails on the second batch when remove fails after the first", async () => {
    const names = Array.from({ length: 21 }, (_, i) => `a/${i}.jpg`);
    const files = names.map((name) => ({ bucket_id: "avatars", name }));
    const summary = await runOrphanStorageCleanup({
      mode: "delete",
      batchSize: 20,
      checkLiveManifest: async () => MANIFEST,
      ensureApproved: async () => MANIFEST,
      listDeleteTargets: async () => files,
      removeBatch: vi
        .fn()
        .mockResolvedValueOnce({ removed: 20 })
        .mockResolvedValueOnce({ removed: 0, error: "storage_remove_failed" }),
      recordResult: async () => {},
    });
    expect(summary.status).toBe("delete_partial");
    expect(summary.removed_count).toBe(20);
  });

  it("delete_complete requires zero delete targets after batches", async () => {
    let pass = 0;
    const summary = await runOrphanStorageCleanup({
      mode: "delete",
      batchSize: 10,
      checkLiveManifest: async () => MANIFEST,
      ensureApproved: async () => MANIFEST,
      listDeleteTargets: async () => {
        pass += 1;
        return pass === 1 ? FILES : [];
      },
      removeBatch: vi.fn().mockResolvedValue({ removed: FILES.length }),
      recordResult: async () => {},
    });
    expect(summary.status).toBe("delete_complete");
  });
});
