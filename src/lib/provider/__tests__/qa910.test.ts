import { describe, expect, it } from "vitest";
import {
  changesHomeModel,
  flaggedSectionErrors,
  flaggedSetupKeys,
  rejectedReviewSections,
} from "../changesHomeModel";
import { profileStateModel, visibilityModel } from "../proHomeModel";
import { dashboardUpcomingBookings } from "../providerWorkHelpers";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";

const data = { hours: true, photo: true, about: true, personal: true, reference: true, babysitting: true, needsBabysitting: false, elderCare: true, needsElderCare: false, subjects: true, needsSubjects: false };
const ok = { ok: true, complete: true, errors: {} };

describe("needs changes shows only the flagged section", () => {
  it("flags identity documents and opens step 3", () => {
    const m = changesHomeModel(data, ok, {}, "identity_documents");
    const flagged = m.applicationItems.filter((i) => i.highlighted);
    expect(flagged.map((i) => [i.key, i.step])).toEqual([["identity", 3]]);
    expect(m.canSubmit).toBe(true);
  });
  it("ignores unknown codes", () => {
    expect(flaggedSectionErrors("other")).toEqual({});
    expect(flaggedSectionErrors(null)).toEqual({});
  });
  it("highlights every section a change request names, not only the stored one", () => {
    // review_reason_code keeps identity_documents; the rejected rows add services and subjects.
    const codes = [
      "identity_documents",
      ...rejectedReviewSections({
        services: [{ status: "approved" }, { status: "rejected" }],
        teaching: [{ status: "rejected" }],
      }),
    ];
    const m = changesHomeModel(data, ok, {}, codes);
    expect(m.applicationItems.filter((i) => i.highlighted).map((i) => i.key)).toEqual([
      "services",
      "identity",
    ]);
    expect(flaggedSetupKeys(codes)).toEqual(["subjects"]);
    // Flagged sections never block resubmitting by themselves.
    expect(m.canSubmit).toBe(true);
  });
  it("adds no section when nothing was rejected", () => {
    expect(rejectedReviewSections({ services: [{ status: "pending" }], teaching: undefined })).toEqual([]);
    expect(rejectedReviewSections({})).toEqual([]);
  });
});

describe("profile state model", () => {
  it("review: hours editable, services read-only, no support link for areas", () => {
    const m = profileStateModel("UNDER_REVIEW");
    expect(m.editable).toEqual(["photo", "about", "hours"]);
    expect(m.servicesReadOnly).toBe(true);
    expect(m.areasSupportLink).toBe(false);
  });
  it("needs changes: nothing editable except the flagged step, own pill", () => {
    const m = profileStateModel("NEEDS_CHANGES", "identity_documents");
    expect(m.editable).toEqual([]);
    expect(m.flaggedHref).toBe("/pro/apply?step=3");
    expect(m.pillKey).toBe("proHome.profileChangesLine");
  });
  it("rejected and suspended are read-only with their own pill", () => {
    expect(profileStateModel("REJECTED")).toMatchObject({ readOnly: true, editable: [], pillKey: "proHome.profileRejectedLine" });
    expect(profileStateModel("SUSPENDED")).toMatchObject({ readOnly: true, editable: [], pillKey: "proHome.profileSuspendedLine" });
  });
  it("approved keeps everything editable", () => {
    expect(profileStateModel("APPROVED").editable).toContain("services");
  });
});

describe("wording", () => {
  it("one review promise and request buttons", () => {
    expect(ar.providerComplete.message).toContain("يومي عمل");
    expect(JSON.stringify(ar.providerComplete)).not.toContain("24 ساعة");
    expect(ar.proWork.accept).toBe("اقبل الطلب");
    expect(ar.proRound2.decline).toBe("اعتذر");
    expect(en.proWork.accept).toBe("Accept request");
    expect(en.proRound2.decline).toBe("Decline");
    for (const k of Object.keys(ar.proHome) as (keyof typeof ar.proHome)[]) expect(en.proHome[k], k).toBeDefined();
  });
  it("vacation group exists when vacation is on", () => {
    const v = visibilityModel([{ service_id: "a", is_eligible: false, failure_reasons: ["account_inactive"] }], { vacation: true, lang: "ar" });
    expect(v.visible).toBe(false);
  });
});

describe("flagged setup rows and ongoing jobs", () => {
  it("maps admin sections to setup editors", () => {
    expect(flaggedSetupKeys("hours_zones")).toEqual(["hours"]);
    expect(flaggedSetupKeys("babysitting_ages")).toEqual(["babysitting"]);
    expect(flaggedSetupKeys("teaching_groups")).toEqual(["subjects"]);
    expect(flaggedSetupKeys("references")).toEqual(["reference"]);
    expect(flaggedSetupKeys("identity_documents")).toEqual([]);
  });
  it("keeps an in-progress job that started earlier on the home list", () => {
    const now = new Date("2026-12-15T12:00:00Z");
    const list = dashboardUpcomingBookings([{ status: "in_progress", start_at: "2026-12-14T18:00:00Z" }, { status: "confirmed", start_at: "2026-12-16T10:00:00Z" }], now, 2);
    expect(list[0].status).toBe("in_progress");
  });
});
