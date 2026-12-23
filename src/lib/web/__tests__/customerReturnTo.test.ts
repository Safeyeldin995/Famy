// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from "vitest";
import {
  CUSTOMER_RETURN_TO_TTL_MS,
  consumeCustomerReturnTo,
  rememberCustomerReturnTo,
  resolvePostLoginReturn,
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

  it("returns to the saved page on /home and clears it in the provider or admin area", () => {
    rememberCustomerReturnTo("/book/p1", 1000);
    expect(resolvePostLoginReturn("/online", 1000)).toBeNull();
    expect(resolvePostLoginReturn("/home", 1000)).toBe("/book/p1");
    rememberCustomerReturnTo("/book/p1", 1000);
    expect(resolvePostLoginReturn("/pro", 1000)).toBeNull();
    expect(resolvePostLoginReturn("/home", 1000)).toBeNull();
    rememberCustomerReturnTo("/profile", 1000);
    expect(resolvePostLoginReturn("/admin/bookings", 1000)).toBeNull();
    expect(consumeCustomerReturnTo(1000)).toBeNull();
  });

  it("keeps a chat link for a provider who signs in from an email: /pro sends them on to it", () => {
    rememberCustomerReturnTo("/messages/c1", 1000);
    expect(resolvePostLoginReturn("/pro", 1000)).toBe("/messages/c1");
    expect(resolvePostLoginReturn("/pro", 1000)).toBeNull();
    // The list and every other customer page stay customer-only, and admins get nothing.
    rememberCustomerReturnTo("/messages", 1000);
    expect(resolvePostLoginReturn("/pro", 1000)).toBeNull();
    rememberCustomerReturnTo("/messages/c1", 1000);
    expect(resolvePostLoginReturn("/admin", 1000)).toBeNull();
  });
});
