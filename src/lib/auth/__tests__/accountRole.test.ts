import { describe, expect, it } from "vitest";
import {
  accountHomePath,
  accountKind,
  accountState,
  bookingEntry,
} from "@/lib/auth/accountRole";
import {
  isCustomerBrowseWebPath,
  isOnlineCustomerWebPath,
} from "@/lib/web/webSurface";

const signedIn = {
  loading: false,
  isAuthenticated: true,
  userId: "u1",
  rolesError: false,
  rolesUserId: "u1",
};

describe("accountKind (one account, one role)", () => {
  it("admin first, then provider, then customer", () => {
    expect(accountKind(["admin"])).toBe("admin");
    expect(accountKind(["admin", "customer"])).toBe("admin");
    expect(accountKind(["provider"])).toBe("provider");
    expect(accountKind(["customer", "provider"])).toBe("provider");
    expect(accountKind(["customer"])).toBe("customer");
    expect(accountKind([])).toBe("none");
  });
});

describe("accountState", () => {
  it("is loading until the session and this user's roles are read", () => {
    expect(accountState({ ...signedIn, loading: true, roles: [] })).toBe("loading");
    expect(accountState({ ...signedIn, rolesUserId: null, roles: [] })).toBe("loading");
    expect(accountState({ ...signedIn, rolesUserId: "someone-else", roles: ["admin"] })).toBe(
      "loading",
    );
  });

  it("is guest when signed out and unknown when roles cannot be read", () => {
    expect(
      accountState({ ...signedIn, isAuthenticated: false, userId: null, rolesUserId: null, roles: [] }),
    ).toBe("guest");
    expect(accountState({ ...signedIn, rolesError: true, roles: [] })).toBe("unknown");
  });

  it("is the account kind once known", () => {
    expect(accountState({ ...signedIn, roles: ["admin"] })).toBe("admin");
    expect(accountState({ ...signedIn, roles: ["customer"] })).toBe("customer");
  });
});

describe("bookingEntry", () => {
  it("shows booking to guests, customers and when roles are unknown", () => {
    expect(bookingEntry("guest", true)).toEqual({ kind: "book" });
    expect(bookingEntry("customer", true)).toEqual({ kind: "book" });
    expect(bookingEntry("unknown", true)).toEqual({ kind: "book" });
  });

  it("matches the server render until the session is read, then hides it while roles load", () => {
    expect(bookingEntry("loading", false)).toEqual({ kind: "book" });
    expect(bookingEntry("loading", true)).toEqual({ kind: "pending" });
  });

  it("never offers booking to an admin or a provider: their own area instead", () => {
    expect(bookingEntry("admin", true)).toEqual({
      kind: "workspace",
      workspace: { to: "/admin", labelKey: "accountWorkspace.admin" },
    });
    expect(bookingEntry("provider", true)).toEqual({
      kind: "workspace",
      workspace: { to: "/pro", labelKey: "accountWorkspace.provider" },
    });
    expect(bookingEntry("none", true)).toEqual({ kind: "none" });
  });
});

describe("accountHomePath (site header account link)", () => {
  it("goes to login, the admin or provider area, or the customer home", () => {
    expect(accountHomePath(false, "guest")).toBe("/login");
    expect(accountHomePath(true, "admin")).toBe("/admin");
    expect(accountHomePath(true, "provider")).toBe("/pro");
    expect(accountHomePath(true, "customer")).toBe("/home");
    expect(accountHomePath(true, "loading")).toBe("/home");
  });
});

describe("customer-only web paths", () => {
  it("covers the public booking pages", () => {
    for (const p of ["/search", "/category/babysitting", "/online/tutors", "/online/tutors/"]) {
      expect(isCustomerBrowseWebPath(p), p).toBe(true);
    }
    for (const p of ["/", "/online", "/online/tutors/abc", "/about", "/category/"]) {
      expect(isCustomerBrowseWebPath(p), p).toBe(false);
    }
  });

  it("covers the signed-in online customer pages, not the shared lesson page", () => {
    for (const p of [
      "/online/tutors/abc/request",
      "/online/lessons",
      "/online/wallet",
      "/online/students",
      "/online/students/me",
      "/setup",
    ]) {
      expect(isOnlineCustomerWebPath(p), p).toBe(true);
    }
    for (const p of [
      "/online/lessons/b1",
      "/online/lessons/b1/room",
      "/online/provider/requests",
      "/online",
      "/online/login",
    ]) {
      expect(isOnlineCustomerWebPath(p), p).toBe(false);
    }
  });
});
