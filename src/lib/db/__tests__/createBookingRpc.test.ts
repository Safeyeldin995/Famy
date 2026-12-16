import { describe, expect, it } from "vitest";
import { buildCreateBookingRpcArgs } from "@/lib/db/queries";

describe("buildCreateBookingRpcArgs", () => {
  it("sends explicit null address for online web requests", () => {
    const args = buildCreateBookingRpcArgs({
      provider_id: "p1",
      service_id: "s1",
      address_id: null,
      start_at: "2026-12-01T10:00:00.000Z",
      end_at: "2026-12-01T11:00:00.000Z",
      idempotency_key: "idem-1",
      service_mode: "online",
      teaching_capability_id: "cap-1",
      teaching_subject_code: "math",
      teaching_curriculum_code: "eg",
      teaching_level_code: "g6",
    });
    expect(args.p_address_id).toBeNull();
    expect(args.p_service_mode).toBe("online");
    expect("p_address_id" in args).toBe(true);
  });

  it("forwards every chosen child and the babysitting answers like mobile", () => {
    const details = { children: [{ id: "c1" }, { id: "c2" }], answers: { sleep: "yes" } };
    const args = buildCreateBookingRpcArgs({
      provider_id: "p1",
      service_id: "s1",
      address_id: "a1",
      start_at: "2026-12-01T10:00:00.000Z",
      end_at: "2026-12-01T13:00:00.000Z",
      idempotency_key: "idem-2",
      family_member_id: "c1",
      children: ["c1", "c2"],
      babysitting_details: details,
    });
    expect(args.p_children).toEqual(["c1", "c2"]);
    expect(args.p_babysitting_details).toEqual(details);
    expect(args.p_family_member_id).toBe("c1");
  });

  it("omits babysitting arguments for other bookings", () => {
    const args = buildCreateBookingRpcArgs({
      provider_id: "p1",
      service_id: "s1",
      address_id: "a1",
      start_at: "2026-12-01T10:00:00.000Z",
      end_at: "2026-12-01T11:00:00.000Z",
      idempotency_key: "idem-3",
    });
    expect("p_children" in args).toBe(false);
    expect("p_babysitting_details" in args).toBe(false);
  });
});
