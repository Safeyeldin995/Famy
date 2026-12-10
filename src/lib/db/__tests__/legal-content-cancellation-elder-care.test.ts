import { PGlite } from "@electric-sql/pglite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { readMigration } from "./push-notifications.harness";

const MIGRATION = "20261210175000_legal_content_cancellation_elder_care.sql";

const OLD_TERMS_AR_SECTION_6 = "6.1 الحجوزات في المنزل: يمكن للعميل إلغاء الحجز من التطبيق. إذا تم الإلغاء خلال الفترة التي تحددها فامي قبل الموعد، أو بعد تحرك مقدم الخدمة، أو لم يحضر العميل، فقد تطبق رسوم إلغاء. يظهر للعميل مقدار الرسوم قبل تأكيد الإلغاء، وتذهب الرسوم لمقدم الخدمة.\n6.2 الدروس الأونلاين: الإلغاء مجاني حتى 4 ساعات قبل موعد الحصة. إذا ألغى الطالب خلال آخر 4 ساعات يحتسب عليه 50% من قيمة الحصة.\n6.3 إذا ألغى المدرس حصة أونلاين مدفوعة، يضاف المبلغ كاملا إلى محفظة الطالب على فامي فورا.\n6.4 المبالغ المستردة من الدروس الأونلاين تضاف إلى رصيد محفظة فامي، ويمكن استخدامها في أي حجز قادم على فامي.\n6.5 في الحجوزات في المنزل المدفوعة إلكترونيا والتي ألغاها مقدم الخدمة أو لم يحضر فيها، يسترد العميل المبلغ بنفس طريقة الدفع كلما أمكن ذلك، خلال مدة لا تتجاوز 7 أيام عمل من تأكيد الاسترداد.\n6.6 في حالة عدم حضور المدرس لحصة أونلاين، يضاف المبلغ المدفوع كاملا إلى محفظة الطالب على فامي. وفي حالة عدم حضور الطالب، تحتسب عليه رسوم الإلغاء المتأخر المطبقة على الدروس الأونلاين. وإذا لم تتوفر بيانات حضور واضحة، يراجع فريق فامي الحصة ويقرر التسوية المناسبة.";
const OLD_TERMS_EN_SECTION_6 = "6.1 In-home bookings: the Customer may cancel a booking in the app. If the cancellation happens within the period Famy sets before the booking time, after the Provider has set off, or if the Customer does not show up, a cancellation fee may apply. The Customer sees the fee before confirming the cancellation, and the fee goes to the Provider.\n6.2 Online lessons: cancellation is free up to 4 hours before the lesson. If the student cancels within the last 4 hours, 50% of the lesson price is charged.\n6.3 If the teacher cancels a paid online lesson, the full amount is added to the student's Famy wallet immediately.\n6.4 Refunds for online lessons are added to the Famy wallet balance and can be used for any future booking on Famy.\n6.5 For in-home bookings paid online that the Provider cancels or does not show up for, the Customer is refunded by the same payment method where possible, within 7 business days of the refund being confirmed.\n6.6 If the teacher does not show up for an online lesson, the full amount paid is added to the student's Famy wallet. If the student does not show up, the late-cancellation fee for online lessons applies. If there is no clear attendance data, the Famy team reviews the lesson and decides the appropriate settlement.";

const TERMS_AR = [
  "شروط وأحكام استخدام فامي",
  "آخر تحديث: 29 نوفمبر 2026",
  "4.7 تقرير الحصة.",
  "",
  "5. الأسعار والدفع",
  "5.1 السعر.",
  "",
  "6. الإلغاء والاسترداد",
  OLD_TERMS_AR_SECTION_6,
  "6.7 يلتزم مقدم الخدمة بعدم إلغاء الحجوزات المؤكدة إلا لعذر حقيقي.",
  "6.8 ضمان أول حصة.",
  "",
  "7. التقييمات والمحتوى",
].join("\n");
const TERMS_EN = [
  "Famy Terms and Conditions",
  "Last updated: 29 November 2026",
  "4.7 Lesson report.",
  "",
  "5. Prices and payment",
  "5.1 Price.",
  "",
  "6. Cancellations and refunds",
  OLD_TERMS_EN_SECTION_6,
  "6.7 Providers must not cancel confirmed bookings except for a genuine reason.",
  "6.8 First-lesson guarantee.",
  "",
  "7. Reviews and content",
].join("\n");
const PRIVACY_AR = [
  "سياسة الخصوصية لفامي",
  "آخر تحديث: 29 نوفمبر 2026",
  "3.8 تقارير الحصص.",
  "",
  "4. لماذا نستخدم بياناتك",
  "- إنشاء حسابك.",
].join("\n");
const PRIVACY_EN = [
  "Famy Privacy Policy",
  "Last updated: 29 November 2026",
  "3.8 Lesson reports.",
  "",
  "4. Why we use your data",
  "- To create your account.",
].join("\n");

type Body = { body_ar: string; body_en: string };
let db: PGlite;

async function seed() {
  await db.exec("DELETE FROM public.settings");
  const rows: [string, Body][] = [
    ["content_terms", { body_ar: TERMS_AR, body_en: TERMS_EN }],
    ["content_privacy", { body_ar: PRIVACY_AR, body_en: PRIVACY_EN }],
  ];
  for (const [key, value] of rows) {
    await db.query("INSERT INTO public.settings (key, value) VALUES ($1, $2::jsonb)", [
      key,
      JSON.stringify(value),
    ]);
  }
}

async function body(key: string): Promise<Body> {
  const res = await db.query<{ value: Body }>("SELECT value FROM public.settings WHERE key = $1", [key]);
  return res.rows[0].value;
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(
    "CREATE SCHEMA IF NOT EXISTS public; CREATE TABLE public.settings (key text PRIMARY KEY, value jsonb NOT NULL, updated_at timestamptz NOT NULL DEFAULT now());",
  );
}, 120_000);

afterAll(async () => {
  await db?.close();
});

describe("legal content migration: cancellation and elder care", () => {
  it("applies, replaces only section 6.1 to 6.6 and keeps the rest", async () => {
    await seed();
    await db.exec(readMigration(MIGRATION));
    const terms = await body("content_terms");

    expect(terms.body_ar).toContain("6.1 لكل خدمة شروط إلغاء خاصة بها");
    expect(terms.body_ar).toContain("الإلغاء مجاني حتى وقت محدد قبل بداية الحجز");
    expect(terms.body_ar).toContain("وتسري شروط الإلغاء والرسوم الظاهرة لك في التطبيق قبل أن تؤكد الإلغاء");
    expect(terms.body_ar).toContain("يضاف المبلغ المدفوع كاملا إلى محفظة فامي");
    expect(terms.body_ar).toContain("بعد خصم رسوم الإلغاء");
    expect(terms.body_ar).not.toContain("4 ساعات");
    expect(terms.body_ar).not.toContain("50%");
    expect(terms.body_ar).toContain("6.7 يلتزم مقدم الخدمة بعدم إلغاء الحجوزات المؤكدة إلا لعذر حقيقي.");
    expect(terms.body_ar).toContain("6.8 ضمان أول حصة.");
    expect(terms.body_ar).toContain("آخر تحديث: 10 ديسمبر 2026");

    expect(terms.body_en).toContain("6.1 Each service has its own cancellation terms");
    expect(terms.body_en).toContain("Cancellation is free up to a set time before the booking starts");
    expect(terms.body_en).toContain("shown to you in the app before you confirm the cancellation");
    expect(terms.body_en).toContain("the full amount paid is added to your Famy wallet");
    expect(terms.body_en).toContain("minus any cancellation fee");
    expect(terms.body_ar).toContain("ويراجع فريق فامي البلاغ ويرد ما يستحقه العميل");
    expect(terms.body_en).toContain("the Famy team reviews the report and refunds what is owed");
    expect(terms.body_en).not.toContain("at that time apply");
    expect(terms.body_en).not.toContain("4 hours");
    expect(terms.body_en).not.toContain("50%");
    expect(terms.body_en).toContain("6.8 First-lesson guarantee.");
    expect(terms.body_en).toContain("Last updated: 10 December 2026");
  });

  it("adds the elder care clauses to the main terms and privacy", async () => {
    const terms = await body("content_terms");
    expect(terms.body_ar).toContain("4.8 رعاية كبار السن");
    expect(terms.body_ar).toContain("منصة وسيطة وليست جهة طبية");
    expect(terms.body_ar).toContain("اتصل بالإسعاف 123");
    expect(terms.body_ar).toContain("جنس مقدم الرعاية");
    expect(terms.body_ar.indexOf("4.8 رعاية كبار السن")).toBeLessThan(terms.body_ar.indexOf("5. الأسعار والدفع"));
    expect(terms.body_en).toContain("4.8 Elder care");
    expect(terms.body_en).toContain("a marketplace, not a medical provider");
    expect(terms.body_en).toContain("call ambulance 123");

    const privacy = await body("content_privacy");
    expect(privacy.body_ar).toContain("3.9 رعاية كبار السن");
    expect(privacy.body_ar).toContain("بيانات حساسة");
    expect(privacy.body_ar).toContain("طلب حذفها");
    expect(privacy.body_ar).toContain("آخر تحديث: 10 ديسمبر 2026");
    expect(privacy.body_en).toContain("3.9 Elder care");
    expect(privacy.body_en).toContain("sensitive data");
    expect(privacy.body_en).toContain("ask us to delete it");
    expect(privacy.body_ar.startsWith("سياسة الخصوصية لفامي")).toBe(true);
    expect(privacy.body_ar).toContain("4. لماذا نستخدم بياناتك\n- إنشاء حسابك.");
  });

  it("creates the separate elder care documents", async () => {
    for (const key of ["content_terms_elder_care", "content_privacy_elder_care"]) {
      const doc = await body(key);
      expect(doc.body_ar.length).toBeGreaterThan(100);
      expect(doc.body_en.length).toBeGreaterThan(100);
    }
    const terms = await body("content_terms_elder_care");
    expect(terms.body_ar).toContain("123");
    expect(terms.body_en).toContain("not a medical provider");
    const privacy = await body("content_privacy_elder_care");
    expect(privacy.body_ar).toContain("بموافقة كبير السن أو وليه");
    expect(privacy.body_en).toContain("guardian or legal representative");
  });

  it("is idempotent", async () => {
    const before = [
      await body("content_terms"),
      await body("content_privacy"),
      await body("content_terms_elder_care"),
      await body("content_privacy_elder_care"),
    ];
    await db.exec(readMigration(MIGRATION));
    const after = [
      await body("content_terms"),
      await body("content_privacy"),
      await body("content_terms_elder_care"),
      await body("content_privacy_elder_care"),
    ];
    expect(after).toEqual(before);
  });

  it("skips the main documents on a fresh database but still sets the elder care keys", async () => {
    await db.exec("DELETE FROM public.settings");
    await db.exec(readMigration(MIGRATION));
    const res = await db.query<{ key: string }>("SELECT key FROM public.settings ORDER BY key");
    expect(res.rows.map((r) => r.key)).toEqual([
      "content_privacy_elder_care",
      "content_terms_elder_care",
    ]);
  });

  it("raises and changes nothing when an anchor is missing", async () => {
    await seed();
    await db.query("UPDATE public.settings SET value = jsonb_set(value, '{body_ar}', to_jsonb(replace(value->>'body_ar', '6.2 الدروس الأونلاين', '6.2 تغير'))) WHERE key = 'content_terms'");
    const before = await body("content_terms");
    await expect(db.exec(readMigration(MIGRATION))).rejects.toThrow(/anchor/);
    expect(await body("content_terms")).toEqual(before);
    expect((await body("content_privacy")).body_ar).toBe(PRIVACY_AR);
  });
});
