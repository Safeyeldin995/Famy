import { describe, expect, it } from "vitest";
import { pickSimulatorDevice } from "../ios-simulator/simulator-pick.mjs";

const SAMPLE = JSON.stringify({
  devicetypes: [
    {
      name: "iPhone 17",
      identifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
    },
    {
      name: "iPhone SE (3rd generation)",
      identifier: "com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation",
    },
  ],
  runtimes: [
    {
      name: "iOS 17.5",
      identifier: "com.apple.CoreSimulator.SimRuntime.iOS-17-5",
      version: "17.5",
      isAvailable: true,
    },
    {
      name: "iOS 18.0",
      identifier: "com.apple.CoreSimulator.SimRuntime.iOS-18-0",
      version: "18.0",
      isAvailable: true,
    },
    {
      name: "iOS 16.0",
      identifier: "com.apple.CoreSimulator.SimRuntime.iOS-16-0",
      version: "16.0",
      isAvailable: false,
    },
  ],
  devices: {
    "com.apple.CoreSimulator.SimRuntime.iOS-18-0": [
      {
        name: "iPhone 17",
        udid: "BBBBBBBB-0000-0000-0000-000000000000",
        state: "Shutdown",
        isAvailable: true,
      },
    ],
    "com.apple.CoreSimulator.SimRuntime.iOS-17-5": [],
  },
});

describe("simulator-pick.mjs", () => {
  it("reuses an existing device on the newest available iOS runtime", () => {
    const pick = pickSimulatorDevice(SAMPLE, "iPhone 17");
    expect(pick).toEqual({
      udid: "BBBBBBBB-0000-0000-0000-000000000000",
      runtimeId: "com.apple.CoreSimulator.SimRuntime.iOS-18-0",
      typeId: "com.apple.CoreSimulator.SimDeviceType.iPhone-17",
      created: false,
    });
  });

  it("returns create args when no matching device exists (SE type id is not a UUID)", () => {
    const pick = pickSimulatorDevice(SAMPLE, "iPhone SE (3rd generation)");
    expect(pick.created).toBe(true);
    expect(pick.udid).toBeNull();
    expect(pick.typeId).toBe("com.apple.CoreSimulator.SimDeviceType.iPhone-SE-3rd-generation");
    expect(pick.runtimeId).toBe("com.apple.CoreSimulator.SimRuntime.iOS-18-0");
  });

  it("throws when the device type name is missing", () => {
    expect(() => pickSimulatorDevice(SAMPLE, "iPhone 99")).toThrow(/no device type/);
  });
});