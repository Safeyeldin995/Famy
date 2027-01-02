import { describe, expect, it } from "vitest";
import {
  patchSearchDeliveryMode,
  patchSearchTeachingDoor,
  type CustomerSearchParams,
} from "../searchUrlSearch";

const services = [
  { id: "lang-svc", slug: "language-learning" },
  { id: "music-svc", slug: "music-lessons" },
  { id: "sit-svc", slug: "hourly-babysitting" },
];

describe("searchUrlSearch fast sequential updates", () => {
  it("mode then door keeps the last door (في المنزل then موسيقى)", () => {
    let prev: CustomerSearchParams = {
      door: "languages",
      mode: "online",
      serviceId: "lang-svc",
    };
    prev = patchSearchDeliveryMode(prev, "in_person", services);
    prev = patchSearchTeachingDoor(prev, "music", services);
    expect(prev.door).toBe("music");
    expect(prev.mode).toBe("in_person");
    expect(prev.serviceId).toBeUndefined();
  });

  it("door then filter chip scope drops teaching serviceId when leaving tutoring URL door", () => {
    let prev: CustomerSearchParams = {
      door: "music",
      mode: "in_person",
      serviceId: "music-svc",
    };
    prev = patchSearchTeachingDoor(prev, "languages", services);
    expect(prev.door).toBe("languages");
    expect(prev.serviceId).toBeUndefined();
  });
});