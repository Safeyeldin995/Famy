import { describe, expect, it } from "vitest";
import {
  OAUTH_MISSING_TOKENS,
  OAuthCallbackError,
  oauthCallbackErrorMessageKey,
  parseOAuthCallbackUrl,
  readOAuthCallbackNonce,
} from "../oauthCallbackUrl";

// Shaped like Supabase access tokens (base64url JWT parts); not real credentials.
const ACCESS = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ0ZXN0In0.c2lnbmF0dXJl";
const REFRESH = "v1-refresh_abc";

describe("parseOAuthCallbackUrl", () => {
  it("reads the implicit-flow tokens from the fragment", () => {
    expect(
      parseOAuthCallbackUrl(`famy://auth/callback#access_token=${ACCESS}&refresh_token=${REFRESH}`),
    ).toEqual({ kind: "tokens", accessToken: ACCESS, refreshToken: REFRESH });
  });

  it("ignores the extra params Supabase adds", () => {
    const url =
      `famy://auth/callback?lang=ar#access_token=${ACCESS}&expires_at=1798000000` +
      `&expires_in=3600&provider_token=ya29.x&refresh_token=${REFRESH}&token_type=bearer&type=signup`;
    expect(parseOAuthCallbackUrl(url)).toEqual({
      kind: "tokens",
      accessToken: ACCESS,
      refreshToken: REFRESH,
    });
  });

  it("decodes URL-encoded values", () => {
    const url =
      "https://famyeg.com/auth/callback#access_token=a%2Eb%2Ec%3D&refresh_token=r%2Bs%2F1";
    expect(parseOAuthCallbackUrl(url)).toEqual({
      kind: "tokens",
      accessToken: "a.b.c=",
      refreshToken: "r+s/1",
    });
  });

  it("returns the error from the fragment with its decoded description", () => {
    const parsed = parseOAuthCallbackUrl(
      "famy://auth/callback#error=access_denied&error_code=access_denied" +
        "&error_description=The+user+denied%20access",
    );
    expect(parsed).toEqual({
      kind: "error",
      error: "access_denied",
      errorCode: "access_denied",
      description: "The user denied access",
    });
  });

  it("returns an error from the query, even next to tokens", () => {
    const parsed = parseOAuthCallbackUrl(
      `famy://auth/callback?error=server_error&error_description=Database+error#access_token=${ACCESS}&refresh_token=${REFRESH}`,
    );
    expect(parsed.kind).toBe("error");
  });

  it("treats a description without an error name as an error", () => {
    expect(parseOAuthCallbackUrl("famy://auth/callback#error_description=boom")).toEqual({
      kind: "error",
      error: "server_error",
      errorCode: null,
      description: "boom",
    });
  });

  it("is empty for a missing URL, a bare callback or an empty fragment", () => {
    expect(parseOAuthCallbackUrl(null)).toEqual({ kind: "empty" });
    expect(parseOAuthCallbackUrl("")).toEqual({ kind: "empty" });
    expect(parseOAuthCallbackUrl("famy://auth/callback")).toEqual({ kind: "empty" });
    expect(parseOAuthCallbackUrl("famy://auth/callback#")).toEqual({ kind: "empty" });
    expect(parseOAuthCallbackUrl("famy://auth/callback?#access_token=&refresh_token=")).toEqual({
      kind: "empty",
    });
  });

  it("refuses half a session", () => {
    for (const url of [
      `famy://auth/callback#access_token=${ACCESS}`,
      `famy://auth/callback#refresh_token=${REFRESH}`,
    ]) {
      expect(parseOAuthCallbackUrl(url)).toEqual({
        kind: "error",
        error: OAUTH_MISSING_TOKENS,
        errorCode: null,
        description: null,
      });
    }
  });

  it("reads a PKCE code from the query", () => {
    expect(parseOAuthCallbackUrl("famy://auth/callback?code=abc-123")).toEqual({
      kind: "code",
      code: "abc-123",
    });
  });

  it("prefers the implicit tokens over a code", () => {
    expect(
      parseOAuthCallbackUrl(
        `famy://auth/callback?code=abc#access_token=${ACCESS}&refresh_token=${REFRESH}`,
      ).kind,
    ).toBe("tokens");
  });

  it("keeps the first value of a repeated key", () => {
    const parsed = parseOAuthCallbackUrl(
      `famy://auth/callback#access_token=${ACCESS}&refresh_token=${REFRESH}&access_token=other`,
    );
    expect(parsed).toMatchObject({ accessToken: ACCESS });
  });

  it("survives a malformed percent sequence", () => {
    expect(
      parseOAuthCallbackUrl("famy://auth/callback#access_token=%E0%A4%A&refresh_token=r"),
    ).toEqual({ kind: "tokens", accessToken: "%E0%A4%A", refreshToken: "r" });
  });
});

describe("oauthCallbackErrorMessageKey", () => {
  it("maps known errors to their own message", () => {
    const err = (error: string, errorCode: string | null = null) =>
      ({ kind: "error", error, errorCode, description: null }) as const;
    expect(oauthCallbackErrorMessageKey(err("access_denied"))).toBe("oauth.deniedBody");
    expect(oauthCallbackErrorMessageKey(err("access_denied", "otp_expired"))).toBe(
      "oauth.linkExpiredBody",
    );
    expect(oauthCallbackErrorMessageKey(err("server_error"))).toBe("oauth.failedBody");
    expect(oauthCallbackErrorMessageKey(err(OAUTH_MISSING_TOKENS))).toBe("oauth.failedBody");
  });

  it("OAuthCallbackError carries the message key", () => {
    const e = new OAuthCallbackError("access_denied", "oauth.deniedBody");
    expect(e).toBeInstanceOf(Error);
    expect(e.message).toBe("OAUTH_CALLBACK_access_denied");
    expect(e.messageKey).toBe("oauth.deniedBody");
  });
});

describe("readOAuthCallbackNonce", () => {
  const N = "0123456789abcdef".repeat(4);
  it("reads oauth_nonce from the query Supabase keeps, next to the fragment tokens", () => {
    const url = `famy://auth/callback?oauth_nonce=${N}#access_token=${ACCESS}&refresh_token=${REFRESH}&sb=`;
    expect(readOAuthCallbackNonce(url)).toBe(N);
    expect(parseOAuthCallbackUrl(url)).toEqual({ kind: "tokens", accessToken: ACCESS, refreshToken: REFRESH });
  });

  it("keeps the first value, and reads it next to an error in the query", () => {
    expect(readOAuthCallbackNonce(`famy://auth/callback?oauth_nonce=${N}&oauth_nonce=x`)).toBe(N);
    expect(
      readOAuthCallbackNonce(`famy://auth/callback?oauth_nonce=${N}&error=server_error#error=server_error`),
    ).toBe(N);
  });

  it("is null when the query has no nonce, even if the fragment has one", () => {
    expect(readOAuthCallbackNonce(`famy://auth/callback#oauth_nonce=${N}&access_token=a`)).toBeNull();
    expect(readOAuthCallbackNonce("famy://auth/callback?oauth_nonce=")).toBeNull();
    expect(readOAuthCallbackNonce("famy://auth/callback")).toBeNull();
    expect(readOAuthCallbackNonce(null)).toBeNull();
  });
});
