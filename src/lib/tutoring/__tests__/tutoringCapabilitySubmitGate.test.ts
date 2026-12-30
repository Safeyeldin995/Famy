import { describe, expect, it } from "vitest";
import type { TeachingCapabilityOption } from "../teachingCapabilities";
import { onlineTeachingCapabilities } from "../teachingCapabilities";
import {
  gateTutoringCapabilityRefreshBeforeSubmit,
  minTeachingSessionPrice,
  minTeachingSessionPriceForServices,
} from "../tutoringCapabilitySubmitGate";

const cap = (overrides: Partial<TeachingCapabilityOption> = {}): TeachingCapabilityOption => ({
  id: "cap-1",
  providerId: "p1",
  serviceId: "svc",
  curriculumId: "cur-1",
  levelId: "lvl-1",
  subjectCode: "math",
  curriculumCode: "nat",
  levelCode: "g10",
  durationMin: 60,
  maxSessionDurationMin: 120,
  price: 400,
  onlineSessionPrice: 300,
  onlineAllowed: true,
  status: "approved",
  subjectNameAr: "رياضيات",
  subjectNameEn: "Math",
  curriculumNameAr: "وطني",
  curriculumNameEn: "National",
  levelNameAr: "ثانوي",
  levelNameEn: "Secondary",
  ...overrides,
});

describe("gateTutoringCapabilityRefreshBeforeSubmit", () => {
  const previous = cap();

  it("blocks when refetch fails", () => {
    expect(
      gateTutoringCapabilityRefreshBeforeSubmit(
        { isError: true, data: [previous] },
        previous.id,
        previous,
        "online",
        onlineTeachingCapabilities,
      ),
    ).toEqual({ ok: false, reason: "load_failed" });
  });

  it("blocks when capability is no longer offered online", () => {
    const offlineOnly = cap({ id: "cap-1", onlineAllowed: false });
    expect(
      gateTutoringCapabilityRefreshBeforeSubmit(
        { isError: false, data: [offlineOnly] },
        previous.id,
        previous,
        "online",
        onlineTeachingCapabilities,
      ),
    ).toEqual({ ok: false, reason: "capability_unavailable" });
  });

  it("blocks when session price changed", () => {
    const raised = cap({ onlineSessionPrice: 350 });
    expect(
      gateTutoringCapabilityRefreshBeforeSubmit(
        { isError: false, data: [raised] },
        previous.id,
        previous,
        "online",
        onlineTeachingCapabilities,
      ),
    ).toEqual({ ok: false, reason: "session_price_changed", capability: raised });
  });

  it("allows submit when price still matches", () => {
    const same = cap();
    expect(
      gateTutoringCapabilityRefreshBeforeSubmit(
        { isError: false, data: [same] },
        previous.id,
        previous,
        "online",
        onlineTeachingCapabilities,
      ),
    ).toEqual({ ok: true, capability: same });
  });
});

describe("minTeachingSessionPrice", () => {
  it("uses online override when delivery mode is online", () => {
    const rows = [cap({ serviceId: "a", onlineSessionPrice: 250 }), cap({ serviceId: "a", price: 500, onlineSessionPrice: 300 })];
    expect(minTeachingSessionPrice(rows, "online", "a")).toBe(250);
    expect(minTeachingSessionPrice(rows, "in_person", "a")).toBe(400);
  });

  it("scopes discovery floor price to services in the active category door", () => {
    const quran = cap({ serviceId: "quran-svc", price: 150, onlineSessionPrice: 150 });
    const lang = cap({ serviceId: "lang-svc", price: 400, onlineSessionPrice: 300 });
    expect(minTeachingSessionPriceForServices([quran, lang], "online", new Set(["lang-svc"]))).toBe(
      300,
    );
  });
});