import { readFileSync } from "node:fs";
import path from "node:path";
import { createInstance } from "i18next";
import { describe, expect, it } from "vitest";
import { ACCOUNT_MIN_AGE_YEARS } from "@/lib/account/accountAge";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { renderParentGuardianEmail } from "@/lib/email/parentGuardianEmail.server";
import { PRIVACY_DOC, TERMS_DOC, type LegalLanguageDoc } from "@/lib/site/legalContent";

// The rule (an account is for 18 and over, a parent books for their children) is written in
// several places. They must keep saying the same thing, in both languages.
const age = String(ACCOUNT_MIN_AGE_YEARS);
const RULE_AR = `الحساب لمن عمره ${age} سنة أو أكثر`;
const RULE_EN = `An account is for people aged ${age} and over`;
const PARENT_AR = "يحجز الآباء والأمهات من حساباتهم لأطفالهم";
const PARENT_EN = "Parents book for their children from their own accounts";

function section(doc: LegalLanguageDoc, number: number): string {
  const found = doc.sections.find((s) => s.heading.startsWith(`${number}. `));
  return [...(found?.paragraphs ?? []), ...(found?.items ?? [])].join("\n");
}

const translations = createInstance();
await translations.init({ resources: { ar: { translation: ar }, en: { translation: en } } });

const readDoc = (file: string) => readFileSync(path.join(process.cwd(), file), "utf8");

describe("every text that states the account age", () => {
  it("terms, privacy and the store listing say the same rule in both languages", () => {
    const texts: [string, string, string][] = [
      ["terms 2", section(TERMS_DOC.ar, 2), section(TERMS_DOC.en, 2)],
      ["privacy 3", section(PRIVACY_DOC.ar, 3), section(PRIVACY_DOC.en, 3)],
      ["listing", readDoc("mobile/store/listing.ar.md"), readDoc("mobile/store/listing.en.md")],
    ];
    for (const [name, arabic, english] of texts) {
      expect(arabic, name).toContain(RULE_AR);
      expect(arabic, name).toContain(PARENT_AR);
      expect(english, name).toContain(RULE_EN);
      expect(english, name).toContain(PARENT_EN);
    }
  });

  it("the refusal states the age and tells a younger person to ask a parent to book", () => {
    expect(ar.bookFlow.errors.ONLINE_AGE_MINIMUM).toContain(RULE_AR);
    expect(ar.bookFlow.errors.ONLINE_AGE_MINIMUM).toContain("اطلب من ولي أمرك أن يحجز لك من حسابه");
    expect(en.bookFlow.errors.ONLINE_AGE_MINIMUM).toContain(RULE_EN);
    expect(en.bookFlow.errors.ONLINE_AGE_MINIMUM).toContain(
      "ask a parent to book for you from their own account",
    );
  });

  it("the refusal also helps an adult whose saved age is wrong", () => {
    expect(ar.bookFlow.errors.ONLINE_AGE_MINIMUM).toContain("تواصل مع الدعم");
    expect(en.bookFlow.errors.ONLINE_AGE_MINIMUM).toContain("contact support");
  });

  it("the app's question asks for the parent's own age, and points to the child's name", () => {
    expect(ar.bookFlow.onlineBirthDatePrompt).toMatch(/عمرك أنت.*لطفلك/);
    expect(en.bookFlow.onlineBirthDatePrompt).toMatch(/your own age.*your child/);
  });

  it("the website sign-up does not invite a student under 18", () => {
    for (const lang of ["ar", "en"]) {
      const t = translations.getFixedT(lang);
      for (const key of ["auth.signUpTitle", "auth.signUpLead", "tutors.signupSeoTitle"]) {
        expect(t(`onlineWeb.${key}`), `${lang} ${key}`).not.toMatch(
          /طالب|للطلاب|student|onlineWeb/i,
        );
      }
    }
    expect(readDoc("src/routes/online.signup.tsx")).not.toMatch(/حساب طالب|[Ss]tudent (or|sign)/);
  });

  it("no text describes a student account, or a parent linked to one", () => {
    for (const doc of [PRIVACY_DOC, TERMS_DOC]) {
      expect(JSON.stringify(doc)).not.toMatch(
        /12 إلى 17|12 to 17|المرتبط بحساب|linked to the student|ولي أمر الطالب|student's parent/,
      );
    }
    const body = "onlineWeb.tutorAccount.body";
    expect(translations.getFixedT("ar")(body)).toContain("ادخل بحساب عميل");
    expect(translations.getFixedT("en")(body)).toContain("a customer account");
  });

  it("the email to a parent does not say that the student books", () => {
    const email = renderParentGuardianEmail({
      studentName: "سارة",
      flagLink: "https://famyeg.com/parent-guardian/flag?token=t",
      downloadLink: "https://famyeg.com/#download",
    });
    for (const text of [email.text, email.html]) {
      expect(text).toContain(RULE_AR.replace("الحساب", "الحساب الآن"));
      expect(text).toContain("ويمكنك أن تحجز له حصصا أونلاين من حسابك");
      expect(text).toContain(`An account is now for people aged ${age} and over`);
      expect(text).not.toMatch(/ويحجز حصصا أونلاين|books online lessons/);
    }
  });

  it("sign-up, the birth date question and the website's answer name the same age", () => {
    for (const lang of ["ar", "en"]) {
      const t = translations.getFixedT(lang);
      for (const key of [
        "auth.terms",
        "bookFlow.onlineBirthDatePrompt",
        "onlineWeb.request.dobLead",
        "onlineWeb.hub.faqMinorA",
      ]) {
        expect(t(key).match(/\d+/g), `${lang} ${key}`).toEqual([age]);
      }
    }
  });

  it("the store forms no longer describe student accounts from 12", () => {
    for (const file of [
      "mobile/store/play-data-safety.md",
      "mobile/store/apple-privacy.md",
      "docs/launch/go-live-checklist.md",
      "docs/launch/store-submission.md",
    ]) {
      expect(readDoc(file), file).not.toMatch(
        /12–17|students? from 12|opened before|target age 18\+ only, or/,
      );
    }
  });
});
