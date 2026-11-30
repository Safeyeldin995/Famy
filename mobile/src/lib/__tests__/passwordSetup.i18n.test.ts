import { describe, expect, it } from "vitest";
import ar from "@shared/i18n/locales/ar";
import en from "@shared/i18n/locales/en";

const codes = ["generic", "authorization_missing", "restart_required", "sign_in_required"] as const;

describe("auth.setPassword.errors locale keys", () => {
  it("exists in ar and en for every mapped error code", () => {
    for (const code of codes) {
      expect(ar.auth.setPassword.errors[code]).toBeTruthy();
      expect(en.auth.setPassword.errors[code]).toBeTruthy();
    }
  });
});