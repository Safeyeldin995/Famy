import { describe, expect, it } from "vitest";
import { onlineLoginMethodHref } from "../onlineLoginMethodHref";

describe("onlineLoginMethodHref", () => {
  it("links the email tab with ?method=email and keeps returnTo", () => {
    expect(onlineLoginMethodHref("?returnTo=%2Fonline%2Ftutors", "email")).toBe(
      "/online/login?returnTo=%2Fonline%2Ftutors&method=email",
    );
  });

  it("drops method for the phone tab", () => {
    expect(onlineLoginMethodHref("?returnTo=%2Fonline%2Ftutors&method=email", "phone")).toBe(
      "/online/login?returnTo=%2Fonline%2Ftutors",
    );
    expect(onlineLoginMethodHref("", "phone")).toBe("/online/login");
  });

  it("keeps the tutor audience and the English language param", () => {
    expect(onlineLoginMethodHref("?as=tutor&lang=en", "email")).toBe("/online/login?as=tutor&lang=en&method=email");
  });
});
