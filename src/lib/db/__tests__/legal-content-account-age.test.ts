import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readMigration } from "./push-notifications.harness";

// The documents saved in the database say that an account is for 18 and over (Terms 3.1 and
// Privacy 3.5), and no longer describe a student who holds an account (Terms 3.2 and 3.3,
// Privacy 3.6). The documents here are synthetic: only their numbering and the first words of
// Terms 3.2 follow Production.
const MIGRATION = "20261227130000_legal_content_account_age_18.sql";

type Body = { body_ar: string; body_en: string };
const TERMS: Body = {
  body_ar: [
    "شروط تجريبية",
    "آخر تحديث: 10 ديسمبر 2026",
    "3. الحساب",
    "3.1 بند تجريبي قديم عن سن 12.",
    "3.1.1 بند تجريبي عن الأطفال.",
    "3.2 في غير الدروس الأونلاين بند تجريبي.",
    "3.3 يدخل الطالب بيانات ولي الأمر.",
    "",
    "4. الخدمة",
    "4.1 بند تجريبي.",
  ].join("\n"),
  body_en: [
    "Synthetic terms",
    "Last updated: 10 December 2026",
    "3. Account",
    "3.1 Old synthetic clause about age 12.",
    "3.1.1 Synthetic clause about children.",
    "3.2 Outside online lessons, a synthetic clause.",
    "3.3 The student enters the parent's details.",
    "",
    "4. Service",
    "4.1 Synthetic clause.",
  ].join("\n"),
};
const APPENDED = {
  ar: "للطلاب من 12 إلى 17 سنة: نجمع تاريخ الميلاد للتأكد من الأهلية للحصص الأونلاين. عند الحاجة نجمع هاتف وإيميل ولي الأمر للربط والتواصل بخصوص الحساب والحجوزات.",
  en: "Students aged 12 to 17: we collect your date of birth to confirm eligibility for online lessons. When required, we also collect a parent or guardian phone number and email to link and contact them about your account and bookings.",
};
const PRIVACY: Body = {
  body_ar: [
    "خصوصية تجريبية",
    "آخر تحديث: 10 ديسمبر 2026",
    "3.4 بند تجريبي.",
    "3.5 بند تجريبي قديم عن الطلاب من 12 إلى 17.",
    "3.6 يدخل الطالب بيانات ولي الأمر.",
    "3.7 بند تجريبي.",
    "3.8 بند تجريبي وفقا للبند 3.1.",
    "",
    APPENDED.ar,
  ].join("\n"),
  body_en: [
    "Synthetic privacy",
    "Last updated: 10 December 2026",
    "3.4 Synthetic clause.",
    "3.5 Old synthetic clause about students aged 12 to 17.",
    "3.6 The student enters the parent's details.",
    "3.7 Synthetic clause.",
    "3.8 Synthetic clause under section 3.1.",
    "",
    APPENDED.en,
  ].join("\n"),
};

let db: PGlite;

async function save(key: string, value: Body) {
  await db.query("INSERT INTO public.settings (key, value) VALUES ($1, $2::jsonb)", [
    key,
    JSON.stringify(value),
  ]);
}

async function body(key: string): Promise<Body> {
  const res = await db.query<{ value: Body }>("SELECT value FROM public.settings WHERE key = $1", [
    key,
  ]);
  return res.rows[0]!.value;
}

const clause = (text: string, number: string) =>
  text.split("\n").filter((line) => line.startsWith(`${number} `));

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    "CREATE TABLE public.settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());",
  );
}, 60_000);
afterAll(async () => db?.close());
beforeEach(async () => {
  await db.exec("DELETE FROM public.settings");
});

const REPLACED = { terms: ["3.1", "3.2", "3.3"], privacy: ["3.5", "3.6"] };
const numbers = (text: string) => text.match(/^\d+(\.\d+)*(?=\.? )/gm);

describe("saved terms and privacy: an account is for 18 and over", () => {
  it("replaces those clauses and the date in both languages, and nothing else", async () => {
    await save("content_terms", TERMS);
    await save("content_privacy", PRIVACY);
    await db.exec(readMigration(MIGRATION));
    const after = { terms: await body("content_terms"), privacy: await body("content_privacy") };

    for (const [text, number] of [
      [after.terms, "3.1"],
      [after.privacy, "3.5"],
    ] as const) {
      const arabic = clause(text.body_ar, number).join();
      const english = clause(text.body_en, number).join();
      expect(arabic).toContain("الحساب لمن عمره 18 سنة أو أكثر");
      expect(arabic).toContain("يحجز الآباء والأمهات من حساباتهم لأطفالهم");
      expect(english).toMatch(/An account is for people aged 18 and over/);
      expect(english).toMatch(/Parents book for their children from their own accounts/);
      expect(text.body_ar).toContain("آخر تحديث: 24 ديسمبر 2026");
      expect(text.body_en).toContain("Last updated: 24 December 2026");
    }
    expect(clause(after.terms.body_ar, "3.2").join()).toMatch(/لا ينشئ الأطفال حسابات/);
    expect(clause(after.terms.body_en, "3.2").join()).toMatch(/Children do not create accounts/);

    const pairs = [
      [TERMS, after.terms, REPLACED.terms, null],
      [PRIVACY, after.privacy, REPLACED.privacy, APPENDED],
    ] as const;
    for (const [before, now, replaced, appended] of pairs) {
      for (const lang of ["ar", "en"] as const) {
        const [was, is] = [before[`body_${lang}`], now[`body_${lang}`]];
        // Every number is still there once and in order, so "section 3.1" still points right.
        expect(numbers(is)).toEqual(numbers(was));
        const changed = replaced.flatMap((number) => clause(is, number));
        expect(changed).toHaveLength(replaced.length);
        // One rule for everybody: nobody is told that a student account exists.
        expect(changed.join()).not.toMatch(/12|17|الطالب|student|opened before|فتحت قبل/);
        // Everything else (but the date and the 12 to 17 paragraph) is the text that was saved.
        const others = (text: string) =>
          text
            .split("\n")
            .filter(
              (line) =>
                !/^(آخر تحديث|Last updated)/.test(line) &&
                !replaced.some((number) => line.startsWith(`${number} `)),
            );
        expect(others(is)).toEqual(
          others(appended ? was.replace(`\n\n${appended[lang]}`, "") : was),
        );
      }
    }

    await db.exec(readMigration(MIGRATION));
    expect(await body("content_terms")).toEqual(after.terms);
    expect(await body("content_privacy")).toEqual(after.privacy);
  });

  it("works on documents saved with Windows line ends", async () => {
    const crlf = (value: Body): Body => ({
      body_ar: value.body_ar.replaceAll("\n", "\r\n"),
      body_en: value.body_en.replaceAll("\n", "\r\n"),
    });
    await save("content_terms", crlf(TERMS));
    await save("content_privacy", crlf(PRIVACY));
    await db.exec(readMigration(MIGRATION));
    const terms = await body("content_terms");
    expect(numbers(terms.body_en)).toEqual(numbers(TERMS.body_en));
    expect(terms.body_en).toContain("3.1 An account is for people aged 18 and over");
    await db.exec(readMigration(MIGRATION));
    expect(await body("content_terms")).toEqual(terms);
  });

  it("does nothing on a database without the documents", async () => {
    await db.exec(readMigration(MIGRATION));
    expect((await db.query("SELECT key FROM public.settings")).rows).toEqual([]);
  });

  it("stops and changes nothing when a clause is not the one it expects", async () => {
    const cases: [string, Body][] = [
      ["no such clause", { ...PRIVACY, body_en: PRIVACY.body_en.replace("3.5 Old", "Old") }],
      [
        "another subject",
        { ...PRIVACY, body_ar: PRIVACY.body_ar.replace("من 12 إلى 17.", "عن الدفع.") },
      ],
      [
        "several lines",
        {
          ...PRIVACY,
          body_en: PRIVACY.body_en.replace("aged 12 to 17.\n3.6", "aged 12\n- more\n3.6"),
        },
      ],
    ];
    const termsCases: [string, Body][] = [
      [
        "terms 3.2 with another start",
        { ...TERMS, body_en: TERMS.body_en.replace("Outside online lessons", "In general") },
      ],
      [
        "terms 3.3 not about a parent",
        { ...TERMS, body_ar: TERMS.body_ar.replace("بيانات ولي الأمر", "بيانات الدفع") },
      ],
      [
        "terms 3.3 of two lines",
        { ...TERMS, body_en: TERMS.body_en.replace("details.\n\n4.", "details.\nmore\n\n4.") },
      ],
    ];
    for (const [name, terms] of termsCases) {
      await db.exec("DELETE FROM public.settings");
      await save("content_terms", terms);
      await save("content_privacy", PRIVACY);
      await expect(db.exec(readMigration(MIGRATION)), name).rejects.toThrow(/nothing was changed/);
      expect(await body("content_terms"), name).toEqual(terms);
      expect(await body("content_privacy"), name).toEqual(PRIVACY);
    }
    for (const [name, privacy] of cases) {
      await db.exec("DELETE FROM public.settings");
      await save("content_terms", TERMS);
      await save("content_privacy", privacy);
      await expect(db.exec(readMigration(MIGRATION)), name).rejects.toThrow(/nothing was changed/);
      expect(await body("content_terms"), name).toEqual(TERMS);
      expect(await body("content_privacy"), name).toEqual(privacy);
    }
  });
});
