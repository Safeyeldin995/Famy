import fs from "node:fs";
import { describe, expect, it } from "vitest";
import ar from "@/lib/i18n/locales/ar";

const sql = fs.readFileSync("supabase/migrations/20261217180000_admin_queue_counts_match_lists.sql", "utf8");

describe("admin «مطلوب منك» badges use the same rule as their lists", () => {
  it("counts providers with a pending teaching group, like admin_work_queue_provider_ids", () => {
    expect(sql).toContain("'GROUP BY c.provider_id'");
    expect(sql).toContain("RAISE EXCEPTION 'admin queue counts: teaching groups still counted per group'");
    expect((ar as any).adminHome.queue.pending_teaching_groups).toBe("مدرسون لديهم مواد تحتاج موافقة");
  });
  it("skips deleted accounts in both the application badges and their list", () => {
    expect(sql).toContain("public.admin_work_queue_counts()");
    expect(sql).toContain("public.admin_work_queue_provider_ids(text)");
    expect(sql).toContain("p.deleted_at IS NULL");
    expect(sql).toContain("dp.deleted_at IS NOT NULL");
  });
});
