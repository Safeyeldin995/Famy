import { describe, expect, it } from "vitest";
import ar from "../locales/ar";
import en from "../locales/en";

describe("online lesson submit copy (#1107)", () => {
  it("asks to send the request again instead of confirm", () => {
    expect(ar.bookFlow.sessionPriceChanged).toContain("ثم أرسل الطلب مرة أخرى");
    expect(ar.bookFlow.sessionPriceChanged).not.toContain("اضغط تأكيد");
    expect(en.bookFlow.sessionPriceChanged).toMatch(/send the request again/i);
  });
});