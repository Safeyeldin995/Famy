/**
 * 20261227100000_private_push_email_text.sql: push shows on a locked phone and email
 * leaves Famy, and both read the one notifications row the in-app list reads. That row
 * must not say how the older person is; the visit report itself does, after sign-in.
 * The lesson report and school year texts are covered in lesson-reports.test.ts and
 * student-learning-profile.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { notificationText } from "@/components/famio/customerNotifications";
import { renderNotificationEmail } from "@/lib/email/notificationEmailTemplate";
import { buildExpoPushMessages } from "../../../../supabase/functions/send-push-notifications/expo-push";
import {
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { applySql } from "./monitoring-privilege-harness";
import { readMigration } from "./push-notifications.harness";

const MIGRATION = "20261227100000_private_push_email_text.sql";
const HEALTH_WORDS =
  /doctor|condition|follow.?up|stable|blood|sugar|pulse|medic|طبيب|الحالة|متابعة|مستقر|ضغط|سكر|نبض|دواء|أدوية/i;

let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

type Note = {
  id: string;
  type: string;
  title: string;
  body: string;
  title_en: string;
  title_ar: string;
  body_en: string;
  body_ar: string;
  payload: Record<string, unknown>;
  deep_link: string;
};

/** Submits a visit report as the provider and returns what the family was sent. */
async function reportVisit(condition: string): Promise<{ bookingId: string; note: Note }> {
  const { bookingId, serviceId } = await seedLifecycleBooking(db, { status: "confirmed" });
  const [service] = await queryRows<{ category: string }>(
    db,
    `SELECT category_id::text AS category FROM public.services WHERE id = $1`,
    [serviceId],
  );
  // The fixture service is an elder care one for this report only; booking is not under test.
  const fixture = (category: string, status: string) =>
    db.exec(`SET session_replication_role = replica;
      UPDATE public.services SET category_id = ${category} WHERE id = '${serviceId}';
      UPDATE public.bookings SET status = '${status}' WHERE id = '${bookingId}';
      SET session_replication_role = origin;`);
  await fixture(`(SELECT id FROM public.categories WHERE slug = 'elderly-care')`, "in_progress");
  const sent = await tryAsUser(
    db,
    IDS.providerUser,
    `SELECT public.submit_elder_visit_report(
       $1::uuid, 190::smallint, 110::smallint, NULL, NULL, 72::smallint,
       '[]'::jsonb, NULL, $2::text, 'Chest pain since the morning'::text)`,
    [bookingId, condition],
  );
  await fixture(`'${service!.category}'`, "completed");
  expect(sent.error).toBeUndefined();
  const notes = await queryRows<Note>(
    db,
    `SELECT id::text, type, title, body, title_en, title_ar, body_en, body_ar, payload, deep_link
       FROM public.notifications
      WHERE booking_id = $1 AND user_id = $2 AND type LIKE 'elder_visit_report%'`,
    [bookingId, IDS.customer],
  );
  expect(notes).toHaveLength(1);
  return { bookingId, note: notes[0]! };
}

/** Everything the row can put on a locked phone, in an inbox or in the app list. */
function renderedTexts(note: Note): string[] {
  return (["ar", "en"] as const).flatMap((locale) => {
    const shown = notificationText(note, locale);
    const push = buildExpoPushMessages(
      ["ExponentPushToken[x]"],
      (locale === "ar" ? note.title_ar : note.title_en) || note.title_en,
      (locale === "ar" ? note.body_ar : note.body_en) || note.body_en,
      note.deep_link,
      note.id,
      IDS.customer,
    );
    const email = renderNotificationEmail({
      locale,
      recipientName: null,
      titleAr: note.title_ar,
      titleEn: note.title_en,
      bodyAr: note.body_ar,
      bodyEn: note.body_en,
      deepLink: note.deep_link,
      siteOrigin: "https://example.com",
      kind: note.type,
    });
    return [shown.title!, shown.body!, JSON.stringify(push), email.subject, email.text];
  });
}

describe("elder visit report notification", () => {
  it("a report that needs a doctor is urgent, without saying why", async () => {
    const { bookingId, note } = await reportVisit("needs_doctor");
    expect(note).toMatchObject({
      type: "elder_visit_report_urgent",
      title: "Important visit report: read it now",
      title_en: "Important visit report: read it now",
      title_ar: "تقرير زيارة مهم، اقرأه الآن",
      body: "Open the report and act as soon as possible.",
      body_en: "Open the report and act as soon as possible.",
      body_ar: "افتح التقرير وتصرف في أقرب وقت",
      deep_link: `/booking/${bookingId}`,
    });
    expect(note.payload.priority).toBe("high");
    for (const text of renderedTexts(note)) expect(text).not.toMatch(HEALTH_WORDS);
  });

  it("goes to push, and this type is not emailed", async () => {
    const { note } = await reportVisit("needs_doctor");
    const push = await queryRows<{ status: string }>(
      db,
      `SELECT status FROM public.notification_outbox WHERE notification_id = $1`,
      [note.id],
    );
    expect(push).toEqual([{ status: "queued" }]);
    const email = await queryRows(
      db,
      `SELECT 1 FROM public.notification_email_outbox WHERE notification_id = $1`,
      [note.id],
    );
    expect(email).toHaveLength(0);
  });

  it.each(["stable", "needs_follow_up"])("a %s report keeps the usual text", async (condition) => {
    const { note } = await reportVisit(condition);
    expect(note).toMatchObject({
      type: "elder_visit_report_ready",
      title: "Elder visit report is ready",
      title_en: "Elder visit report is ready",
      title_ar: "تقرير الزيارة جاهز",
      body: "See what the nurse recorded during the visit.",
      body_en: "See what the nurse recorded during the visit.",
      body_ar: "اطلع على ما سجلته الممرضة أثناء الزيارة",
    });
    expect(note.payload.priority).toBe("normal");
    for (const text of renderedTexts(note)) expect(text).not.toMatch(HEALTH_WORDS);
  });

  it("the family still reads the condition in the app, and the admin still finds the visit", async () => {
    const { bookingId } = await reportVisit("needs_doctor");
    const family = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.get_elder_visit_report($1)->>'general_condition' AS condition`,
      [bookingId],
    );
    expect(family.rows?.[0]?.condition).toBe("needs_doctor");

    const listed = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT to_jsonb(r)::text AS r FROM public.admin_elder_visit_needs_doctor_booking_ids() r`,
    );
    expect(listed.error).toBeUndefined();
    expect(JSON.stringify(listed.rows)).toContain(bookingId);
    const counts = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT to_jsonb(c)::text AS c FROM public.admin_work_queue_counts() c`,
    );
    const queue = counts.rows
      ?.map((row) => JSON.parse(row.c as string) as Record<string, unknown>)
      .find((row) => Object.values(row).includes("elder_visit_reports_needs_doctor"));
    expect(Object.values(queue ?? {})).toContain(listed.rows?.length);
  });
});

describe("private push and email text migration", () => {
  const FUNCTIONS = {
    submit_elder_visit_report: "{postgres=X/postgres,authenticated=X/postgres}",
    submit_lesson_report: "{postgres=X/postgres,authenticated=X/postgres}",
    process_lesson_report_reminders: "{postgres=X/postgres,service_role=X/postgres}",
    advance_student_grades: "{postgres=X/postgres,service_role=X/postgres}",
  };

  const snapshot = () =>
    queryRows<{ name: string; def: string; acl: string; secdef: boolean; config: string }>(
      db,
      `SELECT proname::text AS name, pg_get_functiondef(oid) AS def, proacl::text AS acl,
              prosecdef AS secdef, proconfig::text AS config
         FROM pg_proc
        WHERE pronamespace = 'public'::regnamespace AND proname = ANY($1) ORDER BY proname`,
      [Object.keys(FUNCTIONS)],
    );

  it("keeps the grants, SECURITY DEFINER and search_path, and a second run changes nothing", async () => {
    const before = await snapshot();
    expect(Object.fromEntries(before.map((f) => [f.name, f.acl]))).toEqual(FUNCTIONS);
    for (const f of before) {
      expect(f.secdef, f.name).toBe(true);
      expect(f.config, f.name).toBe("{search_path=public}");
    }
    await applySql(db, readMigration(MIGRATION));
    expect(await snapshot()).toEqual(before);
  });

  it("stops without changing anything when a live function is not the expected version", async () => {
    const patched = await snapshot();
    // Back to the functions as they are before this migration: its own list, new text to old.
    const sql = readMigration(MIGRATION);
    const undo = sql
      .replace("CONTINUE WHEN", "CONTINUE WHEN false AND")
      .replaceAll("v_patch[3]", "v_patch[0]")
      .replaceAll("v_patch[2]", "v_patch[3]")
      .replaceAll("v_patch[0]", "v_patch[2]");
    await applySql(db, undo);
    const unpatched = await snapshot();
    const bodies = await queryRows<{ name: string; md5: string }>(
      db,
      `SELECT proname::text AS name, md5(prosrc) AS md5 FROM pg_proc
        WHERE pronamespace = 'public'::regnamespace AND proname = ANY($1)`,
      [Object.keys(FUNCTIONS)],
    );
    expect(Object.fromEntries(bodies.map((f) => [f.name, f.md5]))).toEqual({
      submit_elder_visit_report: "0f75ad9385ddcc76cf86545a121d8486",
      submit_lesson_report: "3dab7757c57035e8409524e06a58ab56",
      process_lesson_report_reminders: "7f30c3bf1a8ebff2b2c944bca5c10259",
      advance_student_grades: "f9e7cb4016167ef087b489d4148859d1",
    });

    // The last function in the list drifts, so the ones before it are already patched when
    // the migration stops.
    await db.exec(`DO $$ BEGIN
      EXECUTE replace(pg_get_functiondef('public.advance_student_grades()'::regprocedure),
        'أصبح في', 'نص آخر');
    END $$;`);
    const drifted = await snapshot();
    expect(drifted).not.toEqual(unpatched);
    await expect(applySql(db, sql)).rejects.toThrow(
      /private push and email text: .*advance_student_grades/,
    );
    expect(await snapshot()).toEqual(drifted);

    // Put back as expected, the same migration goes through.
    await db.exec(unpatched.map((f) => `${f.def};`).join("\n"));
    await applySql(db, sql);
    expect(await snapshot()).toEqual(patched);
  });
});
