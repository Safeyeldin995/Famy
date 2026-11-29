import { describe, expect, it } from "vitest";
import { CREDENTIAL_TRANSLATED_FIELDS, credentialDisplay } from "../credentialText";

describe("credentialDisplay", () => {
  const fields = CREDENTIAL_TRANSLATED_FIELDS.provider_education;

  it("never lists proper-name fields as translatable", () => {
    const all = Object.values(CREDENTIAL_TRANSLATED_FIELDS).flat() as string[];
    expect(all).not.toContain("institution");
    expect(all).not.toContain("place");
    expect(all).not.toContain("issuer");
  });

  it("uses the translation for an Arabic row read in English and keeps the original", () => {
    const tr: Record<string, string> = { degree: "Bachelor of Arts", field_of_study: "English" };
    const d = credentialDisplay(
      { degree: "ليسانس آداب", field_of_study: "لغة إنجليزية" },
      fields,
      (f) => tr[f],
      "en",
    );
    expect(d.isTranslated).toBe(true);
    expect(d.translated).toEqual({ degree: "Bachelor of Arts", field_of_study: "English" });
    expect(d.original).toEqual({ degree: "ليسانس آداب", field_of_study: "لغة إنجليزية" });
  });

  it("shows the provider's own words when they already match the reader's language", () => {
    const d = credentialDisplay(
      { degree: "بكالوريوس", field_of_study: null },
      fields,
      () => "x",
      "ar",
    );
    expect(d.isTranslated).toBe(false);
    expect(d.translated).toEqual({ degree: "بكالوريوس", field_of_study: "" });
  });

  it("falls back to the original while no translation exists yet", () => {
    const d = credentialDisplay({ degree: "بكالوريوس" }, fields, () => undefined, "en");
    expect(d.isTranslated).toBe(false);
    expect(d.translated.degree).toBe("بكالوريوس");
  });
});
