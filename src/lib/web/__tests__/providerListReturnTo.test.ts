import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  consumeProviderListReturnTo,
  PROVIDER_LIST_RETURN_TTL_MS,
  rememberProviderListReturnTo,
} from "../providerListReturnTo";

describe("providerListReturnTo", () => {
  const store = new Map<string, string>();

  beforeEach(() => {
    store.clear();
    vi.stubGlobal("sessionStorage", {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
      removeItem: (k: string) => store.delete(k),
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("stores search and category URLs only", () => {
    expect(rememberProviderListReturnTo("/search?serviceId=s1", 1000)).toBe(true);
    expect(consumeProviderListReturnTo(1500)).toBe("/search?serviceId=s1");
    rememberProviderListReturnTo("/category/babysitting?zone=z1", 1000);
    expect(consumeProviderListReturnTo(1500)).toBe("/category/babysitting?zone=z1");
    expect(rememberProviderListReturnTo("/home", 1000)).toBe(false);
  });

  it("expires stale entries", () => {
    rememberProviderListReturnTo("/search", 1000);
    expect(consumeProviderListReturnTo(1000 + PROVIDER_LIST_RETURN_TTL_MS + 1)).toBeNull();
  });
});