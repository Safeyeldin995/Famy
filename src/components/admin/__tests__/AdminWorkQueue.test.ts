import { describe, expect, it } from "vitest";
import { WORK_QUEUE_ITEMS } from "../AdminWorkQueue";
import {
  ADMIN_WORK_QUEUE_ITEMS_EXCLUDED_KEYS,
  ADMIN_WORK_QUEUE_KEYS,
  normalizeAdminWorkQueueCounts,
} from "@/lib/db/admin-work-queue";

describe("admin work queue counts", () => {
  const rows = ADMIN_WORK_QUEUE_KEYS.map((key, index) => ({ queue: key, item_count: index }));

  it("maps every server count to its action without losing zeroes", () => {
    const counts = normalizeAdminWorkQueueCounts(rows);
    expect(counts.new_applications).toBe(0);
    expect(counts.resubmitted_applications).toBe(1);
    expect(counts.new_service_requests).toBe(3);
    expect(counts.pending_teaching_groups).toBe(6);
    expect(counts.online_session_reviews).toBe(11);
    expect(counts.payments_pending_review).toBe(13);
    expect(counts.online_lesson_issue_reports).toBe(14);
    expect(counts.ugc_reports).toBe(15);
    expect(counts.provider_incidents).toBe(16);
    expect(WORK_QUEUE_ITEMS.every((item) => item.route.startsWith("/admin/"))).toBe(true);
  });

  it("refuses missing, duplicate, negative or malformed counts instead of showing a false empty queue", () => {
    expect(() => normalizeAdminWorkQueueCounts(rows.slice(1))).toThrow();
    expect(() => normalizeAdminWorkQueueCounts([...rows, rows[0]])).toThrow();
    expect(() =>
      normalizeAdminWorkQueueCounts([{ ...rows[0], item_count: -1 }, ...rows.slice(1)]),
    ).toThrow();
    expect(() =>
      normalizeAdminWorkQueueCounts([{ ...rows[0], item_count: "oops" }, ...rows.slice(1)]),
    ).toThrow();
  });
});

describe("admin work queue labels (#786)", () => {
  it("every card on «مطلوب منك» has Arabic and English text", async () => {
    const { default: ar } = await import("@/lib/i18n/locales/ar");
    const { default: en } = await import("@/lib/i18n/locales/en");
    const arQueue = (ar as any).adminHome.queue as Record<string, string>;
    const enQueue = (en as any).adminHome.queue as Record<string, string>;
    for (const item of WORK_QUEUE_ITEMS) {
      expect(arQueue[item.key], item.key).toBeTruthy();
      expect(enQueue[item.key], item.key).toBeTruthy();
    }
  });

  it("the online lesson reviews card opens the review box, not the whole list", () => {
    const item = WORK_QUEUE_ITEMS.find((i) => i.key === "online_session_reviews");
    expect(item?.hash).toBe("online-session-reviews");
  });
});

describe("admin home work queue coverage (#1038)", () => {
  it("every server queue key has a home card except settlements with no list page", () => {
    const cardKeys = new Set(WORK_QUEUE_ITEMS.map((item) => item.key));
    for (const key of ADMIN_WORK_QUEUE_KEYS) {
      if ((ADMIN_WORK_QUEUE_ITEMS_EXCLUDED_KEYS as readonly string[]).includes(key)) continue;
      expect(cardKeys.has(key), key).toBe(true);
    }
    expect([...ADMIN_WORK_QUEUE_ITEMS_EXCLUDED_KEYS]).toEqual(["pending_settlements"]);
  });

  it("the provider incidents card opens the cases tab on reports-ugc", () => {
    const item = WORK_QUEUE_ITEMS.find((i) => i.key === "provider_incidents");
    expect(item?.route).toBe("/admin/reports-ugc");
    expect(item?.search).toEqual({ tab: "incidents" });
  });
});
