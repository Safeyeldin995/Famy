import { afterEach, describe, expect, it, vi } from "vitest";
import { appleAppSiteAssociation, assetLinksDocument } from "../wellKnown.server";

const PLAY_KEY = Array(32).fill("AB").join(":");
const APK_KEY = Array(32).fill("0F").join(":");

function fingerprints(value: string): string[] | undefined {
  return JSON.parse(assetLinksDocument({ ANDROID_APP_LINK_SHA256: value }))[0]?.target
    .sha256_cert_fingerprints;
}

afterEach(() => vi.restoreAllMocks());

describe("wellKnown app links", () => {
  it("omits Android fingerprints when env is unset", () => {
    expect(JSON.parse(assetLinksDocument({}))).toEqual([]);
  });

  it("includes configured Android fingerprint", () => {
    const doc = JSON.parse(
      assetLinksDocument({
        ANDROID_APP_LINK_SHA256:
          "AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99",
      }),
    );
    expect(doc[0]?.target?.sha256_cert_fingerprints?.[0]).toContain("AA:BB");
  });

  it("keeps the document for one fingerprint exactly as it was", () => {
    expect(assetLinksDocument({ ANDROID_APP_LINK_SHA256: ` ${PLAY_KEY} ` })).toBe(
      `[{"relation":["delegate_permission/common.handle_all_urls"],"target":{"namespace":"android_app","package_name":"com.famy.app","sha256_cert_fingerprints":["${PLAY_KEY}"]}}]`,
    );
  });

  it("lists every fingerprint of a comma-separated value", () => {
    expect(fingerprints(`${PLAY_KEY},${APK_KEY}`)).toEqual([PLAY_KEY, APK_KEY]);
  });

  it("ignores spaces and empty entries, and writes the letters in capitals", () => {
    expect(fingerprints(` ${PLAY_KEY.toLowerCase()} , ,\n${APK_KEY},`)).toEqual([
      PLAY_KEY,
      APK_KEY,
    ]);
  });

  it("splits fingerprints pasted one per line, with or without commas", () => {
    expect(fingerprints(`${PLAY_KEY}\n${APK_KEY}`)).toEqual([PLAY_KEY, APK_KEY]);
    expect(fingerprints(`${PLAY_KEY}\r\n\t${APK_KEY} ${PLAY_KEY}`)).toHaveLength(3);
  });

  it("leaves out a value that is not a SHA-256 fingerprint and says so in the server log", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const sha1 = Array(20).fill("AB").join(":");
    expect(fingerprints(`${sha1},${APK_KEY}`)).toEqual([APK_KEY]);
    expect(fingerprints(sha1)).toBeUndefined();
    expect(assetLinksDocument({ ANDROID_APP_LINK_SHA256: " , " })).toBe("[]");
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it("omits Apple app entries when team id is unset", () => {
    expect(JSON.parse(appleAppSiteAssociation({})).applinks.details).toEqual([]);
  });

  it("builds apple-app-site-association paths", () => {
    const doc = JSON.parse(appleAppSiteAssociation({ APPLE_APP_LINK_TEAM_ID: "ABCDE12345" }));
    expect(doc.applinks.details[0].appID).toBe("ABCDE12345.com.famy.app");
    expect(doc.applinks.details[0].paths).toContain("/online/lessons/*");
  });
});
