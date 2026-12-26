import { describe, expect, it } from "vitest";
import { adminNavBadgeCount, adminNavBadgeRoute } from "../adminNavBadges";
import { ADMIN_WORK_QUEUE_KEYS, type AdminWorkQueueKey } from "@/lib/db/admin-work-queue";

const emptyQueue = Object.fromEntries(ADMIN_WORK_QUEUE_KEYS.map((key) => [key, 0])) as Record<
  AdminWorkQueueKey,
  number
>;

const noExtras = {
  studentParentFlags: 0,
  pendingCertificates: 0,
};

describe("adminNavBadgeCount", () => {
  it("counts only applications on «طلبات الانضمام»", () => {
    const queue = {
      ...emptyQueue,
      new_applications: 2,
      resubmitted_applications: 1,
      pending_documents: 4,
      pending_teaching_groups: 5,
      pending_certificates: 6,
    };
    expect(adminNavBadgeCount("/admin/providers", queue, noExtras)).toBe(3);
  });

  it("gives documents, subject groups and certificates their own tab counts", () => {
    const queue = { ...emptyQueue, new_applications: 2, pending_documents: 4, pending_teaching_groups: 5 };
    const route = (q: string) => adminNavBadgeRoute({ to: "/admin/providers", search: { queue: q } })!;
    expect(adminNavBadgeCount(route("pending_documents"), queue, noExtras)).toBe(4);
    expect(adminNavBadgeCount(route("pending_teaching_groups"), queue, noExtras)).toBe(5);
    // Certificates come from their own list (applications in review left out), not the raw queue.
    expect(
      adminNavBadgeCount(route("pending_certificates"), { ...queue, pending_certificates: 9 }, {
        ...noExtras,
        pendingCertificates: 2,
      }),
    ).toBe(2);
  });

  it("has no count for another view of a route", () => {
    expect(adminNavBadgeRoute({ to: "/admin/providers", search: { view: "all" } })).toBeNull();
    expect(adminNavBadgeRoute({ to: "/admin/providers" })).toBe("/admin/providers");
  });

  it("counts only providers at the cash limit on the finance route", () => {
    const queue = { ...emptyQueue, pending_settlements: 4, providers_at_cash_limit: 2 };
    expect(adminNavBadgeCount("/admin/finance", queue, noExtras)).toBe(2);
  });

  it("does not double-count over-SLA applications in the providers badge", () => {
    const queue = {
      ...emptyQueue,
      new_applications: 1,
      applications_over_sla: 1,
    };
    expect(adminNavBadgeCount("/admin/providers", queue, noExtras)).toBe(1);
  });

  it("sums UGC reports and open provider incidents on «بلاغات المحتوى»", () => {
    const queue = { ...emptyQueue, ugc_reports: 2, provider_incidents: 3 };
    expect(adminNavBadgeCount("/admin/reports-ugc", queue, noExtras)).toBe(5);
  });

  it("uses student parent flag count on student-links", () => {
    expect(
      adminNavBadgeCount("/admin/student-links", emptyQueue, {
        ...noExtras,
        studentParentFlags: 7,
      }),
    ).toBe(7);
  });
});
