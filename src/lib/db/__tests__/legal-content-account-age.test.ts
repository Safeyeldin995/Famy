import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readMigration } from "./push-notifications.harness";

// Terms 3.1 and Privacy 3.5 of the documents saved in the database say that an account is
// for 18 and over. The documents here are synthetic: only their numbering follows Production.
const MIGRATION = "20261227130000_legal_content_account_age_18.sql";

type Body = { body_ar: string; body_en: string };
const TERMS: Body = {
  body_ar: [
    "شروط تجريبية",
    "آخر تحديث: 10 ديسمبر 2026",
    "3. الحساب",
    "3.1 بند تجريبي قديم عن سن 12.",
    "3.1.1 بند تجريبي عن الأطفال.",
    "3.2 بند تجريبي.",
    "3.3 بند ولي الأمر التجريبي.",
  ].join("\n"),
  body_en: [
    "Synthetic terms",
    "Last updated: 10 December 2026",
    "3. Account",
    "3.1 Old synthetic clause about age 12.",
    "3.1.1 Synthetic clause about children.",
    "3.2 Synthetic clause.",
    "3.3 Synthetic parent clause.",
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
    "3.6 بند ولي الأمر التجريبي.",
    "",
    APPENDED.ar,
  ].join("\n"),
  body_en: [
    "Synthetic privacy",
    "Last updated: 10 December 2026",
    "3.4 Synthetic clause.",
    "3.5 Old synthetic clause about students aged 12 to 17.",
    "3.6 Synthetic parent clause.",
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

describe("saved terms 3.1 and privacy 3.5: an account is for 18 and over", () => {
  it("replaces the two clauses and the date in both languages, and nothing else", async () => {
    await save("content_terms", TERMS);
    await save("content_privacy", PRIVACY);
    await db.exec(readMigration(MIGRATION));
    const after = { terms: await body("content_terms"), privacy: await body("content_privacy") };

    for (const [text, number] of [
      [after.terms, "3.1"],
      [after.privacy, "3.5"],
    ] as const) {
      const [arabic, ...moreAr] = clause(text.body_ar, number);
      const [english, ...moreEn] = clause(text.body_en, number);
      expect([...moreAr, ...moreEn]).toEqual([]);
      expect(arabic).toContain("الحساب لمن عمره 18 سنة أو أكثر");
      expect(arabic).toContain("يحجز الآباء والأمهات لأطفالهم من حساباتهم");
      expect(english).toMatch(/An account is for people aged 18 and over/);
      expect(english).toMatch(/[Pp]arents book for their children from their own accounts/);
      expect(`${arabic}${english}`).not.toContain("12");
      expect(text.body_ar).toContain("آخر تحديث: 24 ديسمبر 2026");
      expect(text.body_en).toContain("Last updated: 24 December 2026");
    }
    // Everything but those lines (and the 12 to 17 paragraph) is the text that was saved.
    const others = (text: string, number: string) =>
      text
        .split("\n")
        .filter(
          (line) => !line.startsWith(`${number} `) && !/^(آخر تحديث|Last updated)/.test(line),
        );
    expect(others(after.terms.body_ar, "3.1")).toEqual(others(TERMS.body_ar, "3.1"));
    expect(others(after.terms.body_en, "3.1")).toEqual(others(TERMS.body_en, "3.1"));
    const kept = (text: string, paragraph: string) =>
      others(text.replace(`\n\n${paragraph}`, ""), "3.5");
    expect(others(after.privacy.body_ar, "3.5")).toEqual(kept(PRIVACY.body_ar, APPENDED.ar));
    expect(others(after.privacy.body_en, "3.5")).toEqual(kept(PRIVACY.body_en, APPENDED.en));

    await db.exec(readMigration(MIGRATION));
    expect(await body("content_terms")).toEqual(after.terms);
    expect(await body("content_privacy")).toEqual(after.privacy);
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
