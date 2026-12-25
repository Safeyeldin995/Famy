import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { readMigration } from "./push-notifications.harness";

// The documents saved in the database say that an account is for 18 and over (Terms 3.1 and
// Privacy 3.5), and no longer describe a student who holds an account (Terms 3.2, 3.3 and 4.7,
// Privacy 3.6, 3.8 and the Resend line). The documents here are synthetic: only their numbering,
// the first words of Terms 3.2 and the lines of LIVE follow Production.
const MIGRATION = "20261227130000_legal_content_account_age_18.sql";

type Body = { body_ar: string; body_en: string };
// The end of Terms 4.7 and Privacy 3.8, and the Resend line, as 20261129140000 wrote them.
const LIVE = {
  terms47: {
    ar: "لا يطلع على التقرير إلا العميل صاحب الحجز وولي الأمر المرتبط بحساب الطالب والمدرس وفريق فامي المصرح له.",
    en: "Only the customer who made the booking, the parent linked to the student's account, the teacher and authorised Famy staff can see the report.",
  },
  privacy38: {
    ar: "نعامل هذه التقارير كبيانات أطفال وفقا للبند 3.1، ولا يطلع عليها إلا العميل صاحب الحجز وولي الأمر المرتبط بحساب الطالب والمدرس وفريق فامي المصرح له.",
    en: "We treat these reports as children's data under section 3.1. Only the customer who made the booking, the parent linked to the student's account, the teacher and authorised Famy staff can see them.",
  },
  resend: {
    ar: "- Resend: إرسال الرسائل عبر البريد الإلكتروني، مثل رسائل الحجوزات والمدفوعات وإخطار ولي أمر الطالب.",
    en: "- Resend: email delivery, such as booking and payment emails and notices to a student's parent.",
  },
};
const REMOVED = {
  ar: [" وولي الأمر المرتبط بحساب الطالب", " وإخطار ولي أمر الطالب"],
  en: [" the parent linked to the student's account,", " and notices to a student's parent"],
};
const withoutLinkedParent = (text: string, lang: "ar" | "en") =>
  REMOVED[lang].reduce((now, phrase) => now.replace(phrase, ""), text);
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
    `4.7 بند تجريبي. ${LIVE.terms47.ar}`,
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
    `4.7 Synthetic clause. ${LIVE.terms47.en}`,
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
    `3.8 بند تجريبي. ${LIVE.privacy38.ar}`,
    LIVE.resend.ar,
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
    `3.8 Synthetic clause. ${LIVE.privacy38.en}`,
    LIVE.resend.en,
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
  await db.exec("DELETE FROM public.settings; DROP TABLE IF EXISTS public.student_parent_links;");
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
    expect(clause(after.terms.body_ar, "3.3").join()).toContain("بيانات التواصل الأساسية");
    expect(clause(after.terms.body_en, "3.3").join()).toContain("The main contact details");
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
        const kept = appended ? was.replace(`\n\n${appended[lang]}`, "") : was;
        expect(others(is)).toEqual(others(withoutLinkedParent(kept, lang)));
        expect(is).not.toMatch(/المرتبط بحساب|ولي أمر الطالب|linked to|student's parent/);
      }
    }

    await db.exec(readMigration(MIGRATION));
    expect(await body("content_terms")).toEqual(after.terms);
    expect(await body("content_privacy")).toEqual(after.privacy);
  });

  it("changes the date only when a clause changed", async () => {
    await save("content_terms", TERMS);
    await save("content_privacy", PRIVACY);
    await db.exec(readMigration(MIGRATION));
    await db.exec(`UPDATE public.settings SET value = jsonb_build_object(
      'body_ar', replace(value->>'body_ar', '24 ديسمبر 2026', '5 يناير 2027'),
      'body_en', replace(value->>'body_en', '24 December 2026', '5 January 2027'))`);
    const later = [await body("content_terms"), await body("content_privacy")];
    await db.exec(readMigration(MIGRATION));
    expect([await body("content_terms"), await body("content_privacy")]).toEqual(later);
    expect(later[0]!.body_en).toContain("Last updated: 5 January 2027");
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

  it("stops while a parent is linked to a student account, and not for an old notice", async () => {
    await db.exec(`CREATE TABLE public.student_parent_links (status text NOT NULL);
      INSERT INTO public.student_parent_links VALUES ('notified'), ('linked');`);
    await save("content_terms", TERMS);
    await save("content_privacy", PRIVACY);
    await expect(db.exec(readMigration(MIGRATION))).rejects.toThrow(/nothing was changed/);
    expect(await body("content_terms")).toEqual(TERMS);
    expect(await body("content_privacy")).toEqual(PRIVACY);

    await db.exec("DELETE FROM public.student_parent_links WHERE status = 'linked'");
    await db.exec(readMigration(MIGRATION));
    expect((await body("content_terms")).body_en).toContain("24 December 2026");
  });

  it("stops when another line still names the linked parent", async () => {
    const extra: [keyof Body, string][] = [
      ["body_ar", "ولي الأمر المرتبط بحسابه"],
      ["body_ar", "نبلغ ولي أمر الطالب"],
      ["body_en", "A parent linked to the student can see it"],
      ["body_en", "We tell the student's parent"],
    ];
    for (const [field, line] of extra) {
      for (const [key, value] of [
        ["content_terms", TERMS],
        ["content_privacy", PRIVACY],
      ] as const) {
        await db.exec("DELETE FROM public.settings");
        const changed = { ...value, [field]: `${value[field]}\n${line}` };
        const other = key === "content_terms" ? "content_privacy" : "content_terms";
        await save(key, changed);
        await save(other, key === "content_terms" ? PRIVACY : TERMS);
        await expect(db.exec(readMigration(MIGRATION)), line).rejects.toThrow(
          /nothing was changed/,
        );
        expect(await body(key), line).toEqual(changed);
      }
    }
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
    cases.push(
      [
        "privacy 3.8 in other words",
        { ...PRIVACY, body_en: PRIVACY.body_en.replace("linked to", "of") },
      ],
      ["another Resend line", { ...PRIVACY, body_ar: PRIVACY.body_ar.replace("وإخطار", "وتنبيه") }],
    );
    const termsCases: [string, Body][] = [
      [
        "terms 4.7 in other words",
        { ...TERMS, body_ar: TERMS.body_ar.replace("المرتبط", "المتصل") },
      ],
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
