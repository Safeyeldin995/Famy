import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import {
  PASSWORD_MIN_LENGTH,
  PASSWORD_REQUIREMENTS,
  checkPassword,
  passwordRuleErrorKey,
  isPasswordValid,
  withRequiredPasswordCharacters,
} from "../passwordRule";
import { EMAIL_PASSWORD_MIN_LENGTH } from "../emailAuthCore";

const root = resolve(__dirname, "../../../..");
const read = (p: string) => readFileSync(resolve(root, p), "utf8");

describe("shared password rule", () => {
  it("accepts 8+ characters with an English letter and a digit", () => {
    expect(isPasswordValid("abcd1234")).toBe(true);
    expect(isPasswordValid("Famy-local-ci-2026!")).toBe(true);
  });

  it("rejects short passwords", () => {
    expect(checkPassword("abc123").longEnough).toBe(false);
    expect(isPasswordValid("abc123")).toBe(false);
  });

  it("rejects passwords without a digit or without an English letter", () => {
    expect(checkPassword("abcdefgh")).toMatchObject({
      hasLetter: true,
      hasDigit: false,
      ok: false,
    });
    expect(checkPassword("12345678")).toMatchObject({
      hasLetter: false,
      hasDigit: true,
      ok: false,
    });
    expect(isPasswordValid("كلمةالمرور١٢٣٤")).toBe(false);
  });

  it("keeps the old client constant in sync", () => {
    expect(EMAIL_PASSWORD_MIN_LENGTH).toBe(PASSWORD_MIN_LENGTH);
  });

  it("makes random server passwords follow the rule", () => {
    expect(isPasswordValid(withRequiredPasswordCharacters("________"))).toBe(true);
    expect(isPasswordValid(withRequiredPasswordCharacters("ABCDEFGHIJ"))).toBe(true);
  });

  it("matches the server settings in supabase/config.toml exactly", () => {
    const toml = read("supabase/config.toml");
    expect(toml).toMatch(
      new RegExp(`^minimum_password_length\\s*=\\s*${PASSWORD_MIN_LENGTH}\\s*$`, "m"),
    );
    expect(toml).toMatch(
      new RegExp(`^password_requirements\\s*=\\s*"${PASSWORD_REQUIREMENTS}"\\s*$`, "m"),
    );
  });

  it("lists the same values in the activation guide", () => {
    const doc = read("docs/launch/activation.md");
    expect(doc).toContain(`\`${PASSWORD_MIN_LENGTH}\``);
    expect(doc).toContain(PASSWORD_REQUIREMENTS);
    expect(doc).toMatch(/Pro/);
  });
});

describe("passwordRuleErrorKey", () => {
  it("explains why a password fails, and is silent when empty or valid", () => {
    expect(passwordRuleErrorKey("")).toBeNull();
    expect(passwordRuleErrorKey("abc1")).toBe("auth.ruleLenStrong");
    expect(passwordRuleErrorKey("abcdefgh")).toBe("auth.ruleLettersDigits");
    expect(passwordRuleErrorKey("12345678")).toBe("auth.ruleLettersDigits");
    expect(passwordRuleErrorKey("abcd1234")).toBeNull();
  });
});
