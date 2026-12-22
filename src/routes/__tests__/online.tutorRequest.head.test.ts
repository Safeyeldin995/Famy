import { describe, expect, it } from "vitest";
import { Route } from "../online.tutors.$providerId.request";

describe("online lesson request head", () => {
  it.each(["ar", "en"])("is noindex in the server-rendered head (%s)", (language) => {
    const head = Route.options.head?.({
      matches: [{ routeId: "__root__", loaderData: { language } }],
      params: { providerId: "0b6c1f9e" },
    } as never) as { meta: unknown[] };
    expect(head.meta).toContainEqual({ name: "robots", content: "noindex, nofollow" });
  });
});
