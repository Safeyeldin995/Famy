import { describe, expect, it } from "vitest";
import { isMarketplaceCustomer, marketplaceViewer } from "../marketplaceViewer";

const signedIn = {
  loading: false,
  isAuthenticated: true,
  userId: "u1",
  rolesError: false,
  rolesUserId: "u1",
};

describe("marketplaceViewer", () => {
  it("waits while the session is loading", () => {
    expect(
      marketplaceViewer({ ...signedIn, loading: true, isAuthenticated: false, userId: null, roles: [] }),
    ).toBe("loading");
  });

  it("is a guest without a session", () => {
    expect(
      marketplaceViewer({ ...signedIn, isAuthenticated: false, userId: null, rolesUserId: null, roles: [] }),
    ).toBe("guest");
  });

  it("waits until the roles of this user are loaded (a fresh sign-in)", () => {
    expect(marketplaceViewer({ ...signedIn, rolesUserId: null, roles: [] })).toBe("loading");
    expect(marketplaceViewer({ ...signedIn, rolesUserId: "someone-else", roles: ["customer"] })).toBe(
      "loading",
    );
  });

  it("a customer may search", () => {
    expect(marketplaceViewer({ ...signedIn, roles: ["customer"] })).toBe("customer");
  });

  it("an admin, a provider or an account with no role may not (the RPC would refuse them)", () => {
    expect(marketplaceViewer({ ...signedIn, roles: ["admin"] })).toBe("notCustomer");
    expect(marketplaceViewer({ ...signedIn, roles: ["provider"] })).toBe("notCustomer");
    expect(marketplaceViewer({ ...signedIn, roles: ["customer", "provider"] })).toBe("notCustomer");
    expect(marketplaceViewer({ ...signedIn, roles: [] })).toBe("notCustomer");
  });

  it("lets the server decide when the roles could not be read", () => {
    expect(marketplaceViewer({ ...signedIn, rolesError: true, roles: [] })).toBe("unknown");
  });
});

describe("isMarketplaceCustomer", () => {
  it("matches the RPC rule: customer and not provider", () => {
    expect(isMarketplaceCustomer(["customer"])).toBe(true);
    expect(isMarketplaceCustomer(["customer", "admin"])).toBe(true);
    expect(isMarketplaceCustomer(["customer", "provider"])).toBe(false);
    expect(isMarketplaceCustomer(["admin"])).toBe(false);
  });
});
