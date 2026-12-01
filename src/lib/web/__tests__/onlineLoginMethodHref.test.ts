import { describe, expect, it } from "vitest";
import { onlineLoginMethodHref } from "../onlineLoginMethodHref";

describe("onlineLoginMethodHref", () => {
  it("links the email tab with ?method=email and keeps returnTo", () => {
    expect(onlineLoginMethodHref({ returnTo: "/online/tutors" }, "email")).toBe(
      "/online/login?returnTo=%2Fonline%2Ftutors&method=email",
    );
  });

  it("drops method for the phone tab", () => {
    expect(onlineLoginMethodHref({ returnTo: "/online/tutors" }, "phone")).toBe(
      "/online/login?returnTo=%2Fonline%2Ftutors",
    );
    expect(onlineLoginMethodHref({}, "phone")).toBe("/online/login");
  });

  it("keeps the tutor audience", () => {
    expect(onlineLoginMethodHref({ as: "tutor" }, "email")).toBe("/online/login?as=tutor&method=email");
  });
});
