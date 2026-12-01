import { describe, expect, it } from "vitest";
import { defaultDoorServiceId, offeredServiceIds } from "../defaultDoorService";

const fullDay = { id: "full-day" };
const hourly = { id: "hourly" };
const row = (id: string) => ({ services: [{ service: { id } }] });

describe("defaultDoorServiceId", () => {
  it("opens on the service someone nearby offers, not the first by name", () => {
    expect(defaultDoorServiceId([fullDay, hourly], [row("hourly")])).toBe("hourly");
  });

  it("keeps catalogue order among offered services", () => {
    expect(defaultDoorServiceId([fullDay, hourly], [row("hourly"), row("full-day")])).toBe(
      "full-day",
    );
  });

  it("falls back to the first service when nobody offers any", () => {
    expect(defaultDoorServiceId([fullDay, hourly], [])).toBe("full-day");
    expect(defaultDoorServiceId([fullDay, hourly], undefined)).toBe("full-day");
  });

  it("has nothing to pick without services", () => {
    expect(defaultDoorServiceId([], [row("hourly")])).toBeNull();
    expect(defaultDoorServiceId(undefined, [row("hourly")])).toBeNull();
  });

  it("ignores rows without a service", () => {
    expect([
      ...offeredServiceIds([{ services: null }, { services: [null, { service: null }] }]),
    ]).toEqual([]);
  });
});
