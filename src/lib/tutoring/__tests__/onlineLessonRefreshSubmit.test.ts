import { describe, expect, it } from "vitest";
import type { TeachingCapabilityOption } from "../teachingCapabilities";
import { onlineTeachingCapabilities } from "../teachingCapabilities";
import { resolveOnlineLessonRefreshBeforeSubmit } from "../onlineLessonRefreshSubmit";

const cap = (price: number, online: number): TeachingCapabilityOption =>
  ({
    id: "cap-1",
    providerId: "p1",
    serviceId: "svc",
    curriculumId: "c",
    levelId: "l",
    subjectCode: "x",
    curriculumCode: "y",
    levelCode: "z",
    durationMin: 60,
    maxSessionDurationMin: 120,
    price,
    onlineSessionPrice: online,
    onlineAllowed: true,
    status: "approved",
    subjectNameAr: "",
    subjectNameEn: "",
    curriculumNameAr: "",
    curriculumNameEn: "",
    levelNameAr: "",
    levelNameEn: "",
  }) as TeachingCapabilityOption;

describe("resolveOnlineLessonRefreshBeforeSubmit", () => {
  it("recomputes promo discount when session price changes", async () => {
    const previous = cap(250, 250);
    const fresh = cap(300, 300);
    const result = await resolveOnlineLessonRefreshBeforeSubmit({
      refetch: { isError: false, data: [fresh] },
      capabilityId: previous.id,
      previousCapability: previous,
      mode: "online",
      eligibleCaps: onlineTeachingCapabilities,
      appliedPromo: { id: "p1", code: "TEN", discount: 25, validatedSubtotal: 250 },
      validatePromo: async () => ({
        ok: true,
        promo_code_id: "p1",
        discount_amount: 30,
      }),
    });
    expect(result.proceed).toBe(false);
    if (result.proceed) return;
    expect(result.notice).toBe("session_price_changed");
    expect(result.promo?.discount).toBe(30);
  });

  it("recomputes promo when the form already shows the new session price", async () => {
    const current = cap(300, 300);
    const result = await resolveOnlineLessonRefreshBeforeSubmit({
      refetch: { isError: false, data: [current] },
      capabilityId: current.id,
      previousCapability: current,
      mode: "online",
      eligibleCaps: onlineTeachingCapabilities,
      appliedPromo: { id: "p1", code: "TEN", discount: 25, validatedSubtotal: 250 },
      validatePromo: async () => ({
        ok: true,
        promo_code_id: "p1",
        discount_amount: 30,
      }),
    });
    expect(result.proceed).toBe(false);
    if (result.proceed) return;
    expect(result.notice).toBe("session_price_changed");
    expect(result.promo?.discount).toBe(30);
  });

  it("drops promo when it fails validation after a price change", async () => {
    const previous = cap(250, 250);
    const fresh = cap(300, 300);
    const result = await resolveOnlineLessonRefreshBeforeSubmit({
      refetch: { isError: false, data: [fresh] },
      capabilityId: previous.id,
      previousCapability: previous,
      mode: "online",
      eligibleCaps: onlineTeachingCapabilities,
      appliedPromo: { id: "p1", code: "TEN", discount: 25, validatedSubtotal: 250 },
      validatePromo: async () => ({ ok: false, reason: "expired" }),
    });
    expect(result.proceed).toBe(false);
    if (result.proceed) return;
    expect(result.notice).toBe("promo_invalidated");
    expect(result.promoInvalidReason).toBe("expired");
    expect(result.promo).toBeNull();
  });
});