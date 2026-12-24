import { readFileSync } from "node:fs";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  completeHappyPath,
  createBookingLifecycleDb,
  expectRejected,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
  updateBookingStatus,
} from "./booking-lifecycle.harness";
import * as filter from "@/lib/chat/abuseFilter";
import { ABUSIVE_CASES, CLEAN_CASES } from "@/lib/chat/__tests__/abuseFilterCases";
import { ALLOWED_CONTACT_CASES } from "@/lib/chat/__tests__/contactFilterCases";

/**
 * 20261226110000_abusive_language_filter: the server refuses clearly abusive
 * words in chat messages and public reviews, whatever client sends them.
 */
const { containsAbusiveLanguage } = filter;
const LISTS = Object.entries(filter).flatMap(([name, value]) =>
  name.startsWith("ABUSE_") ? [value as string] : [],
);
const MIGRATION = "supabase/migrations/20261226110000_abusive_language_filter.sql";
let db: PGlite;
let conversationId: string;
let bookingId: string;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  ({ bookingId } = await seedLifecycleBooking(db));
  await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
  const rows = await queryRows<{ id: string }>(
    db,
    `SELECT id FROM public.conversations WHERE booking_id = $1`,
    [bookingId],
  );
  conversationId = rows[0]!.id;
}, 180_000);

afterAll(async () => {
  await db?.close();
});

const send = (body: string, user: string = IDS.customer) =>
  tryAsUser(
    db,
    user,
    `INSERT INTO public.messages (conversation_id, body) VALUES ($1::uuid, $2) RETURNING id`,
    [conversationId, body],
  );

const sqlAnswer = async (bodies: string[]) =>
  (
    await queryRows<{ bad: boolean }>(
      db,
      `SELECT public.contains_abusive_language(b) AS bad
         FROM unnest($1::text[]) WITH ORDINALITY AS u(b, n) ORDER BY n`,
      [bodies],
    )
  ).map((r) => r.bad);

describe("chat messages", () => {
  it.each(ABUSIVE_CASES)("blocks %s", async (_label, body) => {
    expectRejected(await send(body), /abusive_language/, `blocked: ${body}`);
  });

  it("blocks the provider's messages too", async () => {
    expectRejected(await send("يا كلب", IDS.providerUser), /abusive_language/, "provider");
  });

  it.each(CLEAN_CASES.filter(([, body]) => body))("allows %s", async (_label, body) => {
    const res = await send(body);
    expect(res.error).toBeUndefined();
  });

  it("lets support quote the words, but only a real admin", async () => {
    // The conversation of a disputed booking: the only kind an admin and nobody else writes in.
    const { bookingId: disputed } = await seedLifecycleBooking(db);
    await updateBookingStatus(db, IDS.providerUser, disputed, "confirmed");
    const [{ id }] = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.conversations WHERE booking_id = $1`,
      [disputed],
    );
    const quote = (user: string) =>
      tryAsUser(
        db,
        user,
        `INSERT INTO public.messages (conversation_id, body, sender_role)
         VALUES ($1::uuid, 'كتبت «شرموطة»', 'admin') RETURNING id`,
        [id],
      );
    expectRejected(
      await quote(IDS.customer),
      /abusive_language/,
      "a customer claiming to be admin",
    );
    await db.exec(`ALTER TABLE public.bookings DISABLE TRIGGER USER;
      UPDATE public.bookings SET status = 'disputed' WHERE id = '${disputed}';
      ALTER TABLE public.bookings ENABLE TRIGGER USER;`);
    expect((await quote(IDS.adminUser)).error).toBeUndefined();
  });

  it("never stops the booking's own system messages", async () => {
    const [{ id }] = await queryRows<{ id: string }>(
      db,
      `WITH s AS (SELECT set_config('app.system_message_in_progress', 'on', true))
       INSERT INTO public.messages (conversation_id, body, system_key)
       SELECT $1::uuid, 'يا كلب', 'abuse-test' FROM s RETURNING id`,
      [conversationId],
    );
    expect(id).toBeTruthy();
  });
});

describe("public reviews", () => {
  const review = (comment: string | null) =>
    tryAsUser(
      db,
      IDS.customer,
      `INSERT INTO public.reviews (booking_id, provider_id, customer_id, rating, comment)
       VALUES ($1::uuid, $2::uuid, $3::uuid, 1, $4) RETURNING id`,
      [bookingId, IDS.provider, IDS.customer, comment],
    );

  beforeAll(async () => {
    ({ bookingId } = await seedLifecycleBooking(db));
    await completeHappyPath(db, bookingId);
  });

  it("refuses an abusive comment, then accepts a harsh but clean one", async () => {
    expectRejected(await review("مقدمة خدمة شرموطة"), /abusive_language/, "review");
    expect((await review("خدمة سيئة جدا، تأخرت ساعة ولم تعتذر")).error).toBeUndefined();
  });

  it("refuses an abusive edit and an abusive provider reply", async () => {
    expectRejected(
      await tryAsUser(
        db,
        IDS.customer,
        `UPDATE public.reviews SET comment = 'يا كلب' WHERE booking_id = $1`,
        [bookingId],
      ),
      /abusive_language/,
      "edit",
    );
    expectRejected(
      await tryAsUser(
        db,
        IDS.providerUser,
        `UPDATE public.reviews SET provider_reply = 'انت حمار' WHERE booking_id = $1`,
        [bookingId],
      ),
      /abusive_language/,
      "reply",
    );
  });

  it("an older abusive review can still be hidden by an admin", async () => {
    await db.exec(`
      ALTER TABLE public.reviews DISABLE TRIGGER trg_reviews_block_abuse;
      UPDATE public.reviews SET comment = 'يا كلب' WHERE booking_id = '${bookingId}';
      ALTER TABLE public.reviews ENABLE TRIGGER trg_reviews_block_abuse;`);
    const [{ id }] = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.reviews WHERE booking_id = $1`,
      [bookingId],
    );
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_hide_ugc_review($1::uuid, 'مسيء') AS id`,
      [id],
    );
    expect(res.error).toBeUndefined();
  });
});

describe("the database and the apps give the same answer", () => {
  it("on every shared case", async () => {
    const all = [...ABUSIVE_CASES, ...CLEAN_CASES, ...ALLOWED_CONTACT_CASES].map(([, b]) => b);
    expect(await sqlAnswer(all)).toEqual(all.map(containsAbusiveLanguage));
  });

  it("on random joins of words, letters and marks", async () => {
    const parts = [
      ...LISTS.join("|").split(/[ |]/),
      ..."يا يا يا أنت إنتي انتو أو وأنا ، ؟ \n ال و ب ل ة ى ئ ؤ آ ک ی ـ \u064e é ß İ Ł 1 ٣ ۳ _ - . \u200c \u{1F600} s".split(
        " ",
      ),
      " ",
      " ",
      " ",
      "\n",
    ];
    let seed = 7;
    const next = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    const bodies = Array.from({ length: 4000 }, () =>
      Array.from({ length: 2 + next(5) }, () => parts[next(parts.length)]).join(next(2) ? " " : ""),
    );
    const expected = bodies.map(containsAbusiveLanguage);
    expect(expected.filter(Boolean).length).toBeGreaterThan(500);
    expect(expected.filter((x) => !x).length).toBeGreaterThan(500);
    expect(await sqlAnswer(bodies)).toEqual(expected);
  });

  it("holds the same word lists", async () => {
    const [{ def }] = await queryRows<{ def: string }>(
      db,
      `SELECT prosrc AS def FROM pg_proc WHERE oid = 'public.contains_abusive_language(text)'::regprocedure`,
    );
    const joined = def.replace(/'\s*\|\|\s*'/g, "");
    expect(LISTS).toHaveLength(10);
    for (const list of LISTS) expect(joined).toContain(`'${list}'`);
  });
});

describe("migration safety", () => {
  it("can run twice, and keeps the functions out of the public API", async () => {
    await db.exec(readFileSync(MIGRATION, "utf8"));
    const rows = await queryRows<{ fn: string; anon: boolean; auth: boolean }>(
      db,
      `SELECT p.proname AS fn, has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
         FROM pg_proc p WHERE p.proname IN ('contains_abusive_language', 'tg_block_abusive_language')
        ORDER BY 1`,
    );
    expect(rows).toEqual([
      { fn: "contains_abusive_language", anon: false, auth: false },
      { fn: "tg_block_abusive_language", anon: false, auth: false },
    ]);
  });

  it("stops when the live chat code is not the one it was written against", async () => {
    const [{ def }] = await queryRows<{ def: string }>(
      db,
      `SELECT pg_get_functiondef('public.tg_validate_booking_message()'::regprocedure) AS def`,
    );
    await db.exec(def.replaceAll("app.system_message_in_progress", "app.other_flag"));
    await expect(db.exec(readFileSync(MIGRATION, "utf8"))).rejects.toThrow(/drift/i);
    await db.exec(def);
  });
});
