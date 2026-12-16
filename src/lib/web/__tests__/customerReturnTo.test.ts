// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  CUSTOMER_RETURN_TO_TTL_MS,
  consumeCustomerReturnTo,
  rememberCustomerReturnTo,
} from "../customerReturnTo";

describe("customer return after login", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("returns the remembered page once", () => {
    expect(rememberCustomerReturnTo("/book/p1?serviceId=s1", 1000)).toBe(true);
    expect(consumeCustomerReturnTo(2000)).toBe("/book/p1?serviceId=s1");
    expect(consumeCustomerReturnTo(3000)).toBeNull();
  });

  it("drops unsafe values and expired entries", () => {
    expect(rememberCustomerReturnTo("//evil.com/book/p1", 1000)).toBe(false);
    expect(consumeCustomerReturnTo(1000)).toBeNull();
    rememberCustomerReturnTo("/profile", 1000);
    expect(consumeCustomerReturnTo(1000 + CUSTOMER_RETURN_TO_TTL_MS + 1)).toBeNull();
  });

  it("re-checks a tampered stored value", () => {
    window.sessionStorage.setItem(
      "famy.customerReturnTo",
      JSON.stringify({ to: "https://evil.com", at: 1000 }),
    );
    expect(consumeCustomerReturnTo(1000)).toBeNull();
  });
});
