import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { test, expect, db, seed } from "./fixtures";
import { LOCAL_CI_USERS } from "../fixtures.mjs";

/**
 * The real email worker route of the production build, on the local stack: real ticket,
 * real queue, real PostgREST lookup of the booking. Only Resend is intercepted
 * (intercept-resend.mjs), in a server of its own so no other spec sees email turned on.
 */
const PORT = 8101;
const ORIGIN = `http://127.0.0.1:${PORT}`;
const OUT_DIR = path.resolve("qa/report/local-ci-emails");
const CAPTURE = path.join(OUT_DIR, "resend.jsonl");
const LESSON = seed.bookings.upcoming_paid.bookingId;
const AT_HOME = randomUUID();
const MUSIC = randomUUID();
const LANG_BOOKING = randomUUID();
const ONLINE_ONLY = randomUUID();
/** Bookings this spec inserts; removed in afterAll (seeded lesson rows are cleaned by payment id). */
const FIXTURE_BOOKING_IDS = [AT_HOME, MUSIC, LANG_BOOKING, ONLINE_ONLY];
const CUSTOMER = LOCAL_CI_USERS.customer.email;
const PROVIDER = LOCAL_CI_USERS.tutor.email;
const LANG_PROVIDER = LOCAL_CI_USERS.langTutor.email;

type Email = { to: string[]; subject: string; html: string; text: string; idempotencyKey: string };
let server: ChildProcess;
let providerLocale: string | null = null;
let langProviderLocale: string | null = null;
/** The payments this spec makes up, to find its own notifications again. */
const paymentIds: string[] = [];

function psql(sql: string) {
  execFileSync(
    "psql",
    ["--no-psqlrc", "-X", "-q", "-v", "ON_ERROR_STOP=1", process.env.LOCAL_DB_URL!, "-c", sql],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
}

function insertFixtureBooking(id: string, serviceSlug: string, overrides: Record<string, unknown>) {
  const changes = JSON.stringify({
    id,
    idempotency_key: randomUUID(),
    ...overrides,
  });
  psql(`SET session_replication_role = replica;
    INSERT INTO public.bookings
    SELECT (jsonb_populate_record(b, '${changes}'::jsonb || jsonb_build_object('service_id',
      (SELECT id FROM public.services WHERE slug = '${serviceSlug}')))).*
    FROM public.bookings b WHERE b.id = '${LESSON}';`);
}

/** Writes both «paid» notifications of a booking through the function the payment trigger calls. */
function notifyPaid(bookingId: string) {
  const paymentId = randomUUID();
  paymentIds.push(paymentId);
  const payment = JSON.stringify({
    id: paymentId,
    booking_id: bookingId,
    status: "captured",
    amount: 100,
  });
  psql(`SELECT public.notify_payment_status_change(
    jsonb_populate_record(NULL::public.payments, '${payment}'::jsonb));`);
}

async function runWorker(): Promise<Email[]> {
  fs.writeFileSync(CAPTURE, "");
  const ticket = await db
    .from("notification_email_worker_tickets")
    .insert({})
    .select("id")
    .single();
  if (ticket.error) throw ticket.error;
  const res = await fetch(`${ORIGIN}/api/notifications/email-worker`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ticket: ticket.data.id }),
  });
  expect(res.status, await res.clone().text()).toBe(200);
  expect(await res.json()).toMatchObject({ ok: true, configured: true, retry: 0, dead: 0 });
  return fs
    .readFileSync(CAPTURE, "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Email);
}

/** «الخميس 3 ديسمبر» and the clock time, worked out here and not with the app's formatter. */
async function whenParts(bookingId: string, locale: "ar" | "en") {
  const { data, error } = await db.from("bookings").select("start_at").eq("id", bookingId).single();
  if (error) throw error;
  const tag = locale === "ar" ? "ar-EG-u-nu-latn" : "en-US";
  const part = (options: Intl.DateTimeFormatOptions) =>
    new Date(data.start_at).toLocaleString(tag, { timeZone: "Africa/Cairo", ...options });
  return [
    part({ weekday: "long" }),
    part({ month: "long" }),
    part({ hour: "numeric", minute: "2-digit", hour12: true }),
  ];
}

test.describe.serial("email worker says which booking", () => {
  test.beforeAll(async () => {
    fs.mkdirSync(OUT_DIR, { recursive: true });
    const { data } = await db.from("profiles").select("locale").eq("id", seed.users.tutor).single();
    providerLocale = data?.locale ?? null;
    const english = await db.from("profiles").update({ locale: "en" }).eq("id", seed.users.tutor);
    if (english.error) throw english.error;
    const { data: langProfile } = await db
      .from("profiles")
      .select("locale")
      .eq("id", seed.users.langTutor)
      .single();
    langProviderLocale = langProfile?.locale ?? null;
    const langEnglish = await db.from("profiles").update({ locale: "en" }).eq("id", seed.users.langTutor);
    if (langEnglish.error) throw langEnglish.error;
    // An at-home babysitting visit between the seeded people: a copy of the seeded lesson
    // with another service, so no zone or sitter set-up is needed. Removed again below.
    // One slot per fixture: the tutor overlap constraint is real; do not stack four copies.
    const fixtureWindow = (daysAhead: number) => {
      const start = new Date(Date.now() + daysAhead * 86_400_000);
      return {
        start_at: start.toISOString(),
        end_at: new Date(start.getTime() + 7_200_000).toISOString(),
      };
    };
    insertFixtureBooking(AT_HOME, "hourly-babysitting", {
      service_mode: "in_person",
      ...fixtureWindow(9),
    });
    insertFixtureBooking(MUSIC, "music-lessons", { service_mode: "in_person", ...fixtureWindow(10) });
    insertFixtureBooking(LANG_BOOKING, "language-learning", {
      service_mode: "online",
      provider_id: seed.langProviderId,
      ...fixtureWindow(11),
    });
    insertFixtureBooking(ONLINE_ONLY, "elderly-companionship", {
      service_mode: "online",
      ...fixtureWindow(12),
    });

    server = spawn(
      process.execPath,
      [
        "--import",
        "./qa/local-ci/intercept-resend.mjs",
        "qa/local-ci/serve-build.mjs",
        "--port",
        `${PORT}`,
      ],
      {
        stdio: "ignore",
        env: {
          ...process.env,
          RESEND_CAPTURE_FILE: CAPTURE,
          RESEND_API_KEY: "re_local_ci_intercepted",
          RESEND_FROM_EMAIL: "Famy <notifications@famy-local-ci.test>",
        },
      },
    );
    await expect
      .poll(
        () =>
          fetch(`${ORIGIN}/`).then(
            (r) => r.status,
            () => 0,
          ),
        { timeout: 45_000 },
      )
      .toBe(200);
    // Send whatever the earlier specs queued, so each test reads only its own emails.
    await runWorker();
  });

  test.afterAll(async () => {
    server?.kill();
    const bookingIds = FIXTURE_BOOKING_IDS.join("','");
    // Fixture bookings: always delete by booking_id. Seeded lesson: only rows from our payments.
    let ours = `booking_id IN ('${bookingIds}')`;
    if (paymentIds.length > 0) {
      ours += ` OR (booking_id = '${LESSON}' AND payload->>'payment_id' IN ('${paymentIds.join("','")}'))`;
    }
    psql(`SET session_replication_role = replica;
      DELETE FROM public.notification_email_outbox WHERE notification_id IN
        (SELECT id FROM public.notifications WHERE ${ours});
      DELETE FROM public.notification_outbox WHERE notification_id IN
        (SELECT id FROM public.notifications WHERE ${ours});
      DELETE FROM public.notifications WHERE ${ours};
      DELETE FROM public.bookings WHERE id IN ('${bookingIds}');
      DELETE FROM public.error_logs WHERE context_label = 'email_booking_details_missing';`);
    await db.from("profiles").update({ locale: providerLocale }).eq("id", seed.users.tutor);
    await db.from("profiles").update({ locale: langProviderLocale }).eq("id", seed.users.langTutor);
  });

  for (const [name, bookingId, provider] of [
    ["lesson", LESSON, "Lesson paid"],
    ["at-home", AT_HOME, "Booking paid"],
  ] as const) {
    test(`${name}: customer and provider get the service and the Cairo time`, async () => {
      const { data: booking, error } = await db
        .from("bookings")
        .select("service:services(name_ar, name_en)")
        .eq("id", bookingId)
        .single<{ service: { name_ar: string; name_en: string } }>();
      if (error) throw error;

      notifyPaid(bookingId);
      const emails = await runWorker();
      expect(emails.map((e) => e.to[0]).sort()).toEqual([CUSTOMER, PROVIDER].sort());
      const toCustomer = emails.find((e) => e.to[0] === CUSTOMER)!;
      const toProvider = emails.find((e) => e.to[0] === PROVIDER)!;
      fs.writeFileSync(path.join(OUT_DIR, `${name}-customer.html`), toCustomer.html);
      fs.writeFileSync(path.join(OUT_DIR, `${name}-provider.html`), toProvider.html);

      expect(toCustomer.subject).toBe("تم الدفع");
      expect(toCustomer.text).toContain(`الخدمة: ${booking.service.name_ar}`);
      expect(toProvider.subject).toBe(provider);
      expect(toProvider.text).toContain(`Service: ${booking.service.name_en}`);
      for (const [email, locale] of [
        [toCustomer, "ar"],
        [toProvider, "en"],
      ] as const) {
        for (const part of await whenParts(bookingId, locale)) {
          expect(email.html).toContain(part);
          expect(email.text).toContain(part);
        }
      }
    });
  }

  for (const [label, bookingId, providerEmail, providerSubject] of [
    ["music", MUSIC, PROVIDER, "Lesson paid"],
    ["languages", LANG_BOOKING, LANG_PROVIDER, "Lesson paid"],
    ["online mode alone", ONLINE_ONLY, PROVIDER, "Lesson paid"],
  ] as const) {
    test(`${label}: provider payment email uses lesson wording (#992)`, async () => {
      notifyPaid(bookingId);
      const emails = await runWorker();
      const toProvider = emails.find((e) => e.to[0] === providerEmail)!;
      expect(toProvider.subject).toBe(providerSubject);
      expect(toProvider.text).toMatch(/lesson is ready to go/i);
    });
  }

  test("when complete fails after send, the row is kept and the retry reuses the idempotency key", async () => {
    const paymentId = randomUUID();
    paymentIds.push(paymentId);
    const payment = JSON.stringify({
      id: paymentId,
      booking_id: AT_HOME,
      status: "captured",
      amount: 100,
    });
    psql(`SELECT public.notify_payment_status_change(
      jsonb_populate_record(NULL::public.payments, '${payment}'::jsonb));`);

    psql(
      "REVOKE EXECUTE ON FUNCTION public.complete_notification_email(uuid, text, text, text) FROM service_role;",
    );
    fs.writeFileSync(CAPTURE, "");
    let failed = false;
    try {
      const res = await fetch(`${ORIGIN}/api/notifications/email-worker`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ticket: (
            await db.from("notification_email_worker_tickets").insert({}).select("id").single()
          ).data!.id,
        }),
      });
      failed = res.status === 500;
    } finally {
      psql(
        "GRANT EXECUTE ON FUNCTION public.complete_notification_email(uuid, text, text, text) TO service_role;",
      );
    }
    expect(failed).toBe(true);

    const stuckCount = execFileSync(
      "psql",
      [
        "--no-psqlrc",
        "-X",
        "-q",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        process.env.LOCAL_DB_URL!,
        "-c",
        `SELECT count(*)::int FROM public.notification_email_outbox o
          JOIN public.notifications n ON n.id = o.notification_id
          WHERE n.booking_id = '${AT_HOME}' AND n.payload->>'payment_id' = '${paymentId}'
            AND o.status = 'processing' AND o.attempts = 0`,
      ],
      { encoding: "utf8" },
    ).trim();
    expect(Number(stuckCount)).toBeGreaterThanOrEqual(1);

    const readCaptured = () =>
      fs
        .readFileSync(CAPTURE, "utf8")
        .split("\n")
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Email);
    const sentBeforeRetry = readCaptured();
    expect(sentBeforeRetry.length).toBeGreaterThan(0);

    psql(`UPDATE public.notification_email_outbox o
      SET processing_started_at = processing_started_at - interval '6 minutes'
      FROM public.notifications n
      WHERE n.id = o.notification_id AND n.booking_id = '${AT_HOME}'
        AND n.payload->>'payment_id' = '${paymentId}' AND o.status = 'processing';`);
    const ticket = await db.from("notification_email_worker_tickets").insert({}).select("id").single();
    if (ticket.error) throw ticket.error;
    const retry = await fetch(`${ORIGIN}/api/notifications/email-worker`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ticket: ticket.data.id }),
    });
    const retryBody = await retry.text();
    expect(retry.status, retryBody).toBe(200);
    expect(JSON.parse(retryBody)).toMatchObject({ ok: true, sent: 2 });
    const pending = execFileSync(
      "psql",
      [
        "--no-psqlrc",
        "-X",
        "-q",
        "-t",
        "-v",
        "ON_ERROR_STOP=1",
        process.env.LOCAL_DB_URL!,
        "-c",
        `SELECT count(*)::int FROM public.notification_email_outbox o
          JOIN public.notifications n ON n.id = o.notification_id
          WHERE n.booking_id = '${AT_HOME}' AND n.payload->>'payment_id' = '${paymentId}'
            AND o.status <> 'sent'`,
      ],
      { encoding: "utf8" },
    ).trim();
    expect(Number(pending)).toBe(0);

    const sentAfterRetry = readCaptured();
    expect(sentAfterRetry.length).toBeGreaterThan(sentBeforeRetry.length);
    for (const first of sentBeforeRetry) {
      const recipient = first.to[0];
      const forRecipient = sentAfterRetry.filter((e) => e.to[0] === recipient);
      expect(forRecipient).toHaveLength(2);
      const retry = forRecipient[1]!;
      expect(retry.idempotencyKey).toBe(first.idempotencyKey);
      expect(retry.subject).toBe(first.subject);
      expect(retry.text).toBe(first.text);
      expect(retry.html).toBe(first.html);
    }
  });

  test("a lookup the database refuses still sends, and leaves a trace for the admin", async () => {
    const since = new Date().toISOString();
    notifyPaid(LESSON);
    psql("REVOKE SELECT ON public.bookings FROM service_role;");
    let emails: Email[];
    try {
      emails = await runWorker();
    } finally {
      psql("GRANT SELECT ON public.bookings TO service_role;");
    }
    expect(emails).toHaveLength(2);
    expect(emails.find((e) => e.to[0] === CUSTOMER)?.text).not.toContain("الخدمة:");
    const { data: logs, error } = await db
      .from("error_logs")
      .select("message_safe, source, context_route")
      .eq("context_label", "email_booking_details_missing")
      .gte("created_at", since);
    if (error) throw error;
    expect(logs).toEqual([
      {
        message_safe: "Booking details missing from emails: bookings_read_failed (batch of 2)",
        source: "server",
        context_route: "/api/notifications/email-worker",
      },
    ]);
  });
});
