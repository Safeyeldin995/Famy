import { describe, expect, it, vi } from "vitest";
import { runOrphanStorageCleanup, type OrphanStorageFile } from "../orphanStorageCleanup.server";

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
        throw new Error("orphan_storage_cleanup_count_mismatch");
      },
      listDeleteTargets: async () => FILES,
      removeBatch: remove,
      recordResult: async () => {},
    });
    expect(summary.status).toBe("count_mismatch");
    expect(remove).not.toHaveBeenCalled();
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
