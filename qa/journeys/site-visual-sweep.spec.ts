/**
 * Every screen a guest, a customer, an in-home provider and an online tutor can open on
 * the website, at 360, 390, 768 and 1440, in Arabic and English. A screen fails when it
 * scrolls sideways, hides text or a control behind the edge of the screen or of a box,
 * shows a translation key or Arabic-Indic digits, logs a console error, or has a serious
 * or critical accessibility violation (axe). See visual-sweep.ts for the checks.
 *
 * The routes come from src/routes: the first test fails when a route is neither swept
 * below nor named in LEFT_OUT with its reason.
 *
 * Data: seed.mjs and emulator-seed.mjs (run before the journeys in CI), one in-home
 * booking and one chat for the seeded parent, one customer who has not finished signing
 * up, and one approved provider with a long name and two services. The seeded parent also
 * gets a long name and keeps it. The sweep only reads, so its tests can run side by side (playwright.sweep.config.ts).
 *
 * Screenshots go to qa/report/journeys-screens/site-sweep/ (CI artifact).
 * SITE_SWEEP_SHOTS_ONLY=1 takes them without checking (for "before" pictures).
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { Browser } from "@playwright/test";
import { createClient, type Session, type SupabaseClient } from "@supabase/supabase-js";
import { isWebSurfacePathAllowed } from "../../src/lib/web/webSurface";
import { supabaseAuthStorageKey } from "../local-ci/env.mjs";
import {
  LOCAL_CI_EMULATOR_USERS, LOCAL_CI_PASSWORD, LOCAL_CI_USERS, generatedTestPhone, TEST_PHONE_PREFIX,
} from "../local-ci/fixtures.mjs";
import { stubExternalNetwork } from "../local-ci/stub-network";
import { setKnownOtp, storageStateFor } from "../local-ci/tests/fixtures";
import { captureErrors } from "../tests/helpers";
import { test, expect, db, seed, serviceBySlug, waitForHydration, SCREENSHOT_DIR } from "./fixtures";
import { approvedProvider, LONG_NAME_SUFFIX } from "./admin-helpers";
import { layoutProblems, sweepScreens, unreportedErrors, withLanguage, type Screen } from "./visual-sweep";

const SHOTS_ONLY = process.env.SITE_SWEEP_SHOTS_ONLY === "1";
const WIDTHS = [360, 390, 768, 1440];

/** Routes with no screen of their own to check. */
const LEFT_OUT: Record<string, string> = {
  "/__qa/monitoring-error": "QA only: throws on purpose to test error reporting",
  "/account": "redirects to /profile",
  "/pro/onboarding": "old link: redirects to /pro/apply, /pro/setup or /pro",
  "/auth/callback": "a spinner between Google or Apple and the next screen",
  "/online/auth/callback": "a spinner between Google or Apple and the next screen",
  "/app": "not served on the website",
  "/onboarding": "not served on the website",
  "/account/students": "not served on the website (/online/students is)",
  "/p/$id": "not served on the website (/provider/$id is)",
};

const seeded = seed as typeof seed & {
  emulator: {
    providers: Record<"quran" | "music" | "sitter" | "nurse", string>;
    bookings: Record<
      | "quran_now"
      | "quran_unpaid"
      | "tutor_request"
      | "quran_paid_later"
      | "quran_cancelled_customer"
      | "quran_cancelled_tutor",
      string
    >;
  };
};

type Role =
  | "guest" | "newcomer" | "customer" | "applicant" | "sitter" | "twoServices" | "tutor" | "quranTutor";

/** Rows some screens need: ids filled in by beforeAll, placeholders while the routes are only counted. */
async function openElderCareBookingDetails(page: import("@playwright/test").Page) {
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible({ timeout: 60_000 });
  await page.getByRole("button", { name: /اختر الموعد|Choose/ }).click();
  await page.locator(".booking-times button:enabled").first().click({ timeout: 60_000 });
  await page.getByRole("button", { name: /أكد تفاصيل الزيارة|Confirm visit/ }).click();
  await expect(page.locator("#elder-care-details")).toBeVisible({ timeout: 60_000 });
}

async function openOnlineLessonReschedulePick(page: import("@playwright/test").Page) {
  await page.getByRole("button", { name: /تغيير الموعد|Reschedule/ }).click();
  await expect(page.getByText(/اختر موعدا آخر|Pick another time/)).toBeVisible({ timeout: 60_000 });
}

type Rows = {
  babysittingId: string;
  addressId: string;
  visitId: string;
  chatId: string;
  notOffered: string;
};

function screensFor(rows: Rows): Record<Role, Screen[]> {
  const { providers, bookings } = seeded.emulator ?? { providers: {}, bookings: {} };
  const at = (list: string[]): Screen[] => list.map((p) => ({ name: nameOf(p), path: p }));
  return {
    guest: [
      ...at([
        "/", "/about", "/contact", "/help", "/privacy", "/terms", "/data-deletion",
        "/content/terms", "/content/about", "/content/contact",
        "/content/terms_elder_care", "/content/privacy_elder_care",
        "/open-in-app?to=/pro/bookings", "/account/delete", "/pay/fees-return", "/staff",
        "/login", "/login?as=provider", "/auth/forgot", "/auth/signup", "/auth/email-login",
        "/auth/email-forgot", "/auth/reset-password",
        "/home", "/search", "/category/babysitting", "/category/quran", "/category/elderly-care",
        "/online", "/online/login", "/online/login?method=email", "/online/login?as=tutor",
        "/online/signup", "/online/forgot-password", "/online/forgot-phone", "/online/reset-password",
        "/online/tutors",
      ]),
      { name: "provider-profile", path: `/provider/${providers.sitter}` },
      { name: "online-tutor-profile", path: `/online/tutors/${seed.providerId}` },
      { name: "parent-guardian-flag", path: "/parent-guardian/flag?token=00000000-0000-4000-8000-000000000000" },
    ],
    newcomer: at(["/auth/phone", "/online/complete-profile"]),
    customer: [
      ...at([
        "/home", "/search", "/bookings", "/profile", "/setup", "/addresses", "/addresses/new",
        "/family-members", "/family-members/new", "/favorites", "/promo-codes",
        "/notifications", "/notification-preferences", "/account/delete", "/category/babysitting",
        "/online", "/online/tutors", "/online/lessons", "/online/students", "/online/wallet",
      ]),
      { name: "messages", path: "/messages", previews: true },
      { name: "address-edit", path: `/addresses/${rows.addressId}` },
      { name: "family-member-edit", path: `/family-members/${seed.childId}` },
      { name: "provider-profile", path: `/provider/${providers.sitter}` },
      { name: "provider-profile-nurse", path: `/provider/${providers.nurse}` },
      { name: "category-elderly-care", path: "/category/elderly-care" },
      { name: "book-babysitting", path: `/book/${providers.sitter}` },
      {
        name: "book-elder-care-details",
        path: `/book/${providers.nurse}`,
        prepare: openElderCareBookingDetails,
      },
      { name: "book-music", path: `/book/${providers.music}` },
      { name: "booking-visit", path: `/booking/${rows.visitId}` },
      { name: "chat", path: `/messages/${rows.chatId}` },
      { name: "online-tutor-profile", path: `/online/tutors/${seed.providerId}` },
      { name: "online-tutor-request", path: `/online/tutors/${seed.providerId}/request` },
      { name: "online-lesson-request", path: `/online/lessons/${bookings.tutor_request}` },
      { name: "online-lesson-paid", path: `/online/lessons/${bookings.quran_now}` },
      { name: "online-lesson-unpaid", path: `/online/lessons/${bookings.quran_unpaid}` },
      { name: "online-lesson-paid-later", path: `/online/lessons/${bookings.quran_paid_later}` },
      { name: "online-lesson-cancelled-customer", path: `/online/lessons/${bookings.quran_cancelled_customer}` },
      { name: "online-lesson-cancelled-tutor", path: `/online/lessons/${bookings.quran_cancelled_tutor}` },
      { name: "online-lesson-reschedule-open", path: `/online/lessons/${bookings.quran_unpaid}` },
      {
        name: "online-lesson-reschedule-pick",
        path: `/online/lessons/${bookings.quran_paid_later}`,
        prepare: openOnlineLessonReschedulePick,
      },
      { name: "online-lesson-done", path: `/online/lessons/${seed.bookings.completed_lesson.bookingId}` },
      { name: "online-lesson-room", path: `/online/lessons/${bookings.quran_now}/room` },
      { name: "online-student", path: `/online/students/${seed.childId}` },
    ],
    applicant: at(["/pro/apply", "/pro/apply?step=2", "/pro/apply?step=3"]),
    sitter: [
      ...at([
        "/pro", "/pro/bookings", "/pro/earnings", "/pro/profile", "/pro/profile?page=about",
        "/pro/profile?page=services", "/pro/availability", "/pro/documents", "/pro/demand",
        "/pro/notifications", "/pro/notification-preferences", "/pro/support", "/pro/account/delete",
        "/pro/setup/photo", "/pro/setup/about", "/pro/setup/babysitting", "/pro/setup/elder-care",
        "/pro/setup/reference", "/pro/setup/personal", "/pro/setup/hours",
        "/pro/setup/education", "/pro/setup/experience", "/pro/setup/certificates",
      ]),
      { name: "pro-profile-service", path: `/pro/profile?page=service&id=${rows.babysittingId}` },
      { name: "pro-request-service", path: `/pro/request-service/${rows.notOffered}` },
      { name: "pro-booking", path: `/pro/booking/${rows.visitId}` },
    ],
    // A long name and more than one service: what the one-service fixtures cannot show.
    twoServices: at(["/pro", "/pro/profile", "/pro/profile?page=services", "/online/provider/settings"]),
    tutor: [
      ...at([
        "/pro", "/pro/bookings", "/pro/earnings", "/pro/profile", "/pro/demand", "/pro/setup/subjects",
        "/online", "/online/provider/requests", "/online/provider/lessons", "/online/provider/settings",
      ]),
      { name: "online-lesson-request", path: `/online/lessons/${bookings.tutor_request}` },
      { name: "online-lesson-done", path: `/online/lessons/${seed.bookings.completed_lesson.bookingId}` },
    ],
    quranTutor: [
      { name: "online-lesson-paid", path: `/online/lessons/${bookings.quran_now}` },
      { name: "online-lesson-unpaid", path: `/online/lessons/${bookings.quran_unpaid}` },
      { name: "online-lesson-paid-later", path: `/online/lessons/${bookings.quran_paid_later}` },
      { name: "online-lesson-cancelled-customer", path: `/online/lessons/${bookings.quran_cancelled_customer}` },
      { name: "online-lesson-cancelled-tutor", path: `/online/lessons/${bookings.quran_cancelled_tutor}` },
      { name: "online-lesson-reschedule-open", path: `/online/lessons/${bookings.quran_unpaid}` },
      { name: "online-lesson-done", path: `/online/lessons/${seed.bookings.completed_lesson.bookingId}` },
      { name: "online-lesson-room", path: `/online/lessons/${bookings.quran_now}/room` },
    ],
  };
}

/** Screens reached only by typing a phone number: the code, then the new password. */
const SIGN_UP = [
  ["/login", ["/otp", "/auth/set-password"]],
  ["/online/login", ["/online/otp", "/online/set-password"]],
] as const;

function nameOf(route: string) {
  return route.replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "") || "landing";
}

test("every customer and provider route is swept, or left out with a reason", () => {
  const files = fs
    .readdirSync(path.resolve("src/routes"))
    .filter((f) => /\.tsx$/.test(f) && !/^(admin[._]|admin\.tsx|__root)/.test(f))
    .map((f) => f.replace(/\.tsx$/, ""));
  // A file with an index next to it is only the frame around its children.
  const frames = new Set(files.filter((f) => files.includes(`${f}.index`)));
  const routes = files
    .filter((f) => !frames.has(f))
    .map((f) => (f === "index" ? "/" : `/${f.replace(/\.index$/, "").replace(/_(?=\.|$)/g, "").replace(/\./g, "/")}`));

  const isStatic = (route: string) => !route.includes("$");
  const pattern = (route: string) => new RegExp(`^${route.replace(/\$[A-Za-z]+/g, "[^/]+")}$`);
  const rows = { babysittingId: "x", addressId: "x", visitId: "x", chatId: "x", notOffered: "x" };
  const paths = [
    ...Object.values(screensFor(rows)).flat().map((s) => s.path!.split("?")[0]),
    ...SIGN_UP.flatMap(([, screens]) => screens),
  ];
  const covered = new Set(
    paths.map((p) => routes.find((r) => r === p) ?? routes.find((r) => !isStatic(r) && pattern(r).test(p))),
  );
  expect(routes.filter((r) => !covered.has(r) && !(r in LEFT_OUT))).toEqual([]);
  expect(Object.keys(LEFT_OUT).filter((r) => !routes.includes(r)), "left out, but the route is gone").toEqual([]);
  const notServed = Object.keys(LEFT_OUT).filter((r) => LEFT_OUT[r].startsWith("not served"));
  expect(
    notServed.filter((r) => isWebSurfacePathAllowed(r, undefined, { customerEmailAuthEnabled: true })),
    "left out as not served, but the website serves it",
  ).toEqual([]);
});

test("an error raised before the sweep is called is reported, once", async ({ browser }, info) => {
  const { context, page, errors } = await openSite(browser, undefined, "en", 390);
  await page.goto("/help");
  await waitForHydration(page);
  await page.evaluate(() => console.error("raised while opening the screen"));
  const sweep = () => sweepScreens(page, errors, [{ name: "help" }], { dir: info.outputDir, strict: true });
  const about = (found: string[]) => found.filter((f) => f.includes("raised while opening"));
  expect(about(await sweep())).toHaveLength(1);
  expect(about(await sweep())).toHaveLength(0);
  await context.close();
});

test("text in a closed answer is not cut off; text a box clips is", async ({ page }) => {
  const clip = 'style="overflow:hidden;height:40px;width:300px"';
  const line = (text: string) => `<p style="margin:0;height:60px;width:200px">${text}</p>`;
  await page.setContent(`
    <div ${clip}><details><summary style="height:40px">Q</summary>${line("closed details")}</details></div>
    <button aria-expanded="false" aria-controls="shut">Q</button>
    <div id="shut" style="overflow:hidden;height:0">${line("shut panel")}</div>
    <div ${clip}><details open><summary style="height:10px">Q</summary>${line("open details")}</details></div>
    <button aria-expanded="false" aria-controls="peek">More</button>
    <div id="peek" ${clip}>${line("half shown panel")}</div>
    <div ${clip}>${line("plain box")}</div>`);
  const cut = (await layoutProblems(page, { strict: true })).filter((p) => p.startsWith("cut off")).join("\n");
  for (const text of ["open details", "half shown panel", "plain box"]) expect(cut).toContain(text);
  for (const text of ["closed details", "shut panel"]) expect(cut).not.toContain(text);
});

function publicClient() {
  return createClient(process.env.LOCAL_SUPABASE_URL!, process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY!, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

async function signIn(email: string): Promise<{ client: SupabaseClient; session: Session }> {
  const client = publicClient();
  const { data, error } = await client.auth.signInWithPassword({ email, password: LOCAL_CI_PASSWORD });
  if (error || !data.session) throw new Error(`sign-in ${email}: ${error?.message}`);
  return { client, session: data.session };
}

/**
 * The seeded parent's open request to the seeded sitter, made once per run through the RPC
 * the booking page calls. Each Playwright worker takes its own day, so two never collide.
 */
async function requestVisit(parent: SupabaseClient, addressId: string, serviceId: string, worker: number) {
  const day = new Date(Date.now() + (12 + worker) * 86_400_000).toISOString().slice(0, 10);
  const start = new Date(`${day}T10:00:00Z`);
  const open = await db
    .from("bookings")
    .select("id")
    .eq("provider_id", seeded.emulator.providers.sitter)
    .eq("customer_id", seed.users.customer)
    .eq("start_at", start.toISOString())
    .maybeSingle();
  if (open.error) throw open.error;
  if (open.data) return open.data.id as string;
  const { data: child, error: childError } = await db
    .from("family_members")
    .select("id")
    .eq("customer_id", seed.users.customer)
    .eq("full_name", "سلمى التجربة")
    .single();
  if (childError) throw childError;
  const { data, error } = await parent.rpc("create_booking", {
    p_provider_id: seeded.emulator.providers.sitter,
    p_service_id: serviceId,
    p_address_id: addressId,
    p_start_at: start.toISOString(),
    p_end_at: new Date(start.getTime() + 4 * 3_600_000).toISOString(),
    p_idempotency_key: randomUUID(),
    p_family_member_id: child.id,
    p_supervision_mode: "adult_present",
    p_service_mode: "in_person",
    p_children: [child.id],
    p_babysitting_details: { tasks: ["play"], home_presence: "family_present", pets: ["none"], special_needs: [] },
  });
  if (error) throw new Error(`create_booking: ${error.message}`);
  return (data as { booking_id: string }).booking_id;
}

/** The seeded parent's chat about a confirmed lesson with the Quran tutor, with one message in it. */
async function chatFor(bookingId: string, parent: SupabaseClient) {
  const found = await db.from("conversations").select("id").eq("booking_id", bookingId).maybeSingle();
  if (found.error) throw found.error;
  let id = found.data?.id as string | undefined;
  if (!id) {
    const { data: provider, error } = await db
      .from("providers").select("profile_id").eq("id", seeded.emulator.providers.quran).single();
    if (error) throw error;
    const made = await db
      .from("conversations")
      .insert({ booking_id: bookingId, customer_id: seed.users.customer, provider_user_id: provider.profile_id })
      .select("id")
      .single();
    if (made.error) throw made.error;
    id = made.data.id as string;
  }
  const sent = await parent.from("messages").insert({
    conversation_id: id, sender_id: seed.users.customer, sender_role: "customer",
    body: "مساء الخير، هل يمكن أن نبدأ الحصة بمراجعة سورة الملك؟",
  });
  if (sent.error) throw new Error(`message: ${sent.error.message}`);
  return id;
}

/** A customer whose sign-up stopped before the name and phone (email or Google sign-up). */
async function newcomerSession() {
  const email = `journey-newcomer-${randomUUID()}@famy-local-ci.test`;
  const { error } = await db.auth.admin.createUser({
    email, email_confirm: true, password: LOCAL_CI_PASSWORD, user_metadata: { signup_role: "customer" },
  });
  if (error) throw error;
  return (await signIn(email)).session;
}

const heightFor = (width: number) => (width < 768 ? 780 : 900);

async function openSite(browser: Browser, session: Session | undefined, lang: "ar" | "en", width: number) {
  const state = withLanguage(JSON.parse(fs.readFileSync(storageStateFor("anon"), "utf8")), lang);
  if (session) {
    state.origins[0].localStorage.push({
      name: supabaseAuthStorageKey(process.env.LOCAL_SUPABASE_URL!),
      value: JSON.stringify(session),
    });
  }
  const context = await browser.newContext({
    storageState: state,
    viewport: { width, height: heightFor(width) },
  });
  await stubExternalNetwork(context);
  const page = await context.newPage();
  return { context, page, errors: captureErrors(page) };
}

test.describe("every screen", () => {
  let rows: Rows;
  const sessions: Partial<Record<Role, Session>> = {};

  test.beforeAll(async () => {
    if (!seeded.emulator) throw new Error("run node qa/local-ci/emulator-seed.mjs first");
    const parent = await signIn(LOCAL_CI_USERS.customer.email);
    // A customer name as long as real ones: it shows on every tutor and sitter screen too.
    const named = await db
      .from("profiles")
      .update({ full_name: `${LOCAL_CI_USERS.customer.fullName} ${LONG_NAME_SUFFIX}` })
      .eq("id", seed.users.customer);
    if (named.error) throw named.error;
    const { account } = await approvedProvider("sweep-services");
    const renamed = await db
      .from("profiles").update({ full_name: `${account.fullName} ${LONG_NAME_SUFFIX}` }).eq("id", account.userId);
    if (renamed.error) throw renamed.error;
    Object.assign(sessions, {
      twoServices: account.session,
      customer: parent.session,
      newcomer: await newcomerSession(),
      applicant: (await signIn(LOCAL_CI_EMULATOR_USERS.applicant.email)).session,
      sitter: (await signIn(LOCAL_CI_EMULATOR_USERS.sitter.email)).session,
      tutor: (await signIn(LOCAL_CI_USERS.tutor.email)).session,
      quranTutor: (await signIn(LOCAL_CI_EMULATOR_USERS.quranTutor.email)).session,
    });
    const babysitting = await serviceBySlug("hourly-babysitting");
    const notOffered = await serviceBySlug("elderly-daily-assistance");
    const address = await db
      .from("addresses").select("id").eq("user_id", seed.users.customer).eq("is_default", true).single();
    if (address.error) throw address.error;
    const visitId = await requestVisit(parent.client, address.data.id, babysitting.id, test.info().parallelIndex);
    rows = {
      babysittingId: babysitting.id,
      notOffered: notOffered.id,
      addressId: address.data.id,
      visitId,
      chatId: await chatFor(seeded.emulator.bookings.quran_now, parent.client),
    };
  });

  const report = (failures: string[]) =>
    expect(failures, `${failures.length} findings\n${failures.join("\n")}`).toEqual([]);

  for (const lang of ["ar", "en"] as const) {
    const folder = (width: number, role: string) => {
      const dir = path.join(SCREENSHOT_DIR, "site-sweep", `${lang}-${width}`, role);
      fs.mkdirSync(dir, { recursive: true });
      return dir;
    };

    for (const width of WIDTHS) {
      test(`every customer and provider screen at ${width}px in ${lang}`, async ({ browser }) => {
        test.setTimeout(900_000);
        const failures: string[] = [];
        for (const [role, screens] of Object.entries(screensFor(rows)) as Array<[Role, Screen[]]>) {
          const { context, page, errors } = await openSite(browser, sessions[role], lang, width);
          const found = await sweepScreens(page, errors, screens, {
            dir: folder(width, role), shotsOnly: SHOTS_ONLY, strict: true,
          });
          failures.push(...found.map((f) => `${role}/${f}`));
          await context.close();
        }
        report(failures);
      });
    }

    // The code and password screens open only after a phone number was sent. One number per
    // language, resized through the widths: the server sends 20 codes an hour to one address.
    test(`the code and password screens at every width in ${lang}`, async ({ browser }) => {
      test.setTimeout(180_000);
      const failures: string[] = [];
      for (const [login, screens] of SIGN_UP) {
        const { context, page, errors } = await openSite(browser, undefined, lang, WIDTHS[0]);
        const sweepOpenPage = async (route: string) => {
          await page.waitForURL((url) => url.pathname === route);
          for (const width of WIDTHS) {
            await page.setViewportSize({ width, height: heightFor(width) });
            const found = await sweepScreens(page, errors, [{ name: nameOf(route) }], {
              dir: folder(width, "sign-up"), shotsOnly: SHOTS_ONLY, strict: true,
            });
            failures.push(...found.map((f) => `sign-up/${width}/${f}`));
          }
        };
        const phone = generatedTestPhone(TEST_PHONE_PREFIX.sweepSignUp);
        await page.goto(login);
        await waitForHydration(page);
        await page.locator("input[type=tel]").first().pressSequentially(phone.slice(1));
        await page.getByRole("button", { name: /^(متابعة|Continue)$/ }).click();
        await sweepOpenPage(screens[0]);
        await page.getByTestId("otp-input").fill(await setKnownOtp(`+2${phone}`, "246810", "SIGNUP"));
        await sweepOpenPage(screens[1]);
        await context.close();
      }
      report(failures);
    });
  }

  test("provider apply overnight elder price stepper fits 390px in ar", async ({ browser }) => {
    test.setTimeout(120_000);
    const overnightService = await serviceBySlug("elderly-overnight-assistance");
    const failures: string[] = [];
    const { context, page, errors } = await openSite(browser, sessions.applicant, "ar", 390);
    await page.goto("/pro/apply?step=2");
    await waitForHydration(page);
    await page.getByRole("radio", { name: /رعاية كبار السن|كبار السن/ }).first().click();
    await page.locator("#apply-zones").getByRole("button").first().click();
    const nurseRole = page.getByRole("radio", { name: /ممرض|تمريض/ });
    if (await nurseRole.count()) await nurseRole.first().click();
    const services = page.locator("#apply-services");
    await expect(services).toBeVisible({ timeout: 30_000 });
    await services.getByRole("checkbox", { name: overnightService.name_ar }).click();
    const card = page.locator(".apply-service-card.on");
    await expect(card.getByText(/ليلة/)).toBeVisible({ timeout: 30_000 });
    await expect(card.getByText(/مساء/)).toBeVisible();
    const shotDir = path.join(SCREENSHOT_DIR, "site-sweep", "ar-390", "apply-overnight-elder");
    fs.mkdirSync(shotDir, { recursive: true });
    await card.screenshot({
      path: path.join(shotDir, "provider-apply-overnight-elder-price-card.png"),
    });
    const cardWidth = await card.evaluate((node) => node.scrollWidth);
    const viewport = await page.evaluate(() => document.documentElement.clientWidth);
    if (cardWidth > viewport) {
      failures.push(`apply card horizontal overflow: ${cardWidth}px > ${viewport}px`);
    }
    failures.push(...(await layoutProblems(page, { strict: true })).map((f) => `layout:${f}`));
    failures.push(...unreportedErrors(errors).map((e) => `apply-overnight-elder: console: ${e.slice(0, 200)}`));
    await context.close();
    report(failures);
  });
});
