import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  asServiceRole,
  createBookingLifecycleDb,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
} from "./booking-lifecycle.harness";
import { Route } from "@/routes/api.notifications.email-worker";

const { supabaseAdmin } = vi.hoisted(() => ({ supabaseAdmin: {} as Record<string, unknown> }));
vi.mock("@/integrations/supabase/client.server", () => ({ supabaseAdmin }));

/**
 * 20261128161700_push_email_honest_delivery.sql: honest push statuses, the
 * email channel, the admin «الإشعارات» RPCs and campaign segments.
 */
let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
  await seedLifecycleBooking(db);
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function notify(userId: string, type: string, category = "booking"): Promise<string> {
  const rows = await queryRows<{ id: string }>(
    db,
    `INSERT INTO public.notifications (user_id, type, category, title, title_ar, title_en, body_ar, body_en, deep_link)
     VALUES ($1, $2, $3, 'T', 'عنوان', 'Title', 'نص', 'Body', '/booking/x') RETURNING id`,
    [userId, type, category],
  );
  return rows[0]!.id;
}

async function pushRow(notificationId: string) {
  const rows = await queryRows<{ id: string; status: string }>(
    db,
    `SELECT id, status FROM public.notification_outbox WHERE notification_id = $1`,
    [notificationId],
  );
  return rows[0];
}

async function emailRow(notificationId: string) {
  const rows = await queryRows<{
    id: string;
    status: string;
    attempts: number;
    last_error_safe: string | null;
  }>(
    db,
    `SELECT id, status, attempts, last_error_safe FROM public.notification_email_outbox WHERE notification_id = $1`,
    [notificationId],
  );
  return rows[0];
}

async function setEmail(userId: string, email: string | null) {
  await db.query(`UPDATE public.profiles SET email = $2 WHERE id = $1`, [userId, email]);
}

async function setPrefs(userId: string, prefs: Record<string, boolean>) {
  const cols = Object.keys(prefs);
  await db.query(`DELETE FROM public.notification_preferences WHERE user_id = $1`, [userId]);
  await db.query(
    `INSERT INTO public.notification_preferences (user_id, ${cols.join(", ")})
     VALUES ($1, ${cols.map((_, i) => `$${i + 2}`).join(", ")})`,
    [userId, ...cols.map((c) => prefs[c])],
  );
}

describe("push outbox is honest", () => {
  it("records an opted-out push instead of skipping it, and never claims it", async () => {
    await setPrefs(IDS.customer, { booking_push: false });
    const id = await notify(IDS.customer, "booking_confirmed");
    expect((await pushRow(id))?.status).toBe("opted_out");

    const claimed = await asServiceRole(db, () =>
      queryRows<{ notification_id: string }>(
        db,
        `SELECT notification_id FROM public.claim_notification_outbox_batch(500, 5)`,
      ),
    );
    expect(claimed.map((r) => r.notification_id)).not.toContain(id);
    await db.query(`DELETE FROM public.notification_preferences WHERE user_id = $1`, [
      IDS.customer,
    ]);
  });

  it("a receipt DeviceNotRegistered revokes the token and fails a push that only went to that device", async () => {
    const token = "ExponentPushToken[receipttesttoken0001]";
    await db.query(
      `INSERT INTO public.device_push_tokens (user_id, token, platform) VALUES ($1, $2, 'android')`,
      [IDS.customer, token],
    );
    const id = await notify(IDS.customer, "booking_confirmed");
    const outbox = await pushRow(id);
    await db.query(
      `UPDATE public.notification_outbox SET status = 'sent', delivery = '{"expo_ok":1,"web_ok":0}' WHERE id = $1`,
      [outbox!.id],
    );
    await db.query(
      `INSERT INTO public.notification_push_tickets (outbox_id, ticket_id, token) VALUES ($1, 'ticket-1', $2)`,
      [outbox!.id, token],
    );

    await asServiceRole(db, () =>
      db.query(
        `SELECT public.apply_push_ticket_receipt('ticket-1', 'error', 'DeviceNotRegistered')`,
      ),
    );

    const tokenRow = await queryRows<{ revoked: boolean }>(
      db,
      `SELECT revoked_at IS NOT NULL AS revoked FROM public.device_push_tokens WHERE token = $1`,
      [token],
    );
    expect(tokenRow[0]?.revoked).toBe(true);
    const after = await queryRows<{ status: string; last_error_safe: string }>(
      db,
      `SELECT status, last_error_safe FROM public.notification_outbox WHERE id = $1`,
      [outbox!.id],
    );
    expect(after[0]).toEqual({ status: "dead", last_error_safe: "receipt:DeviceNotRegistered" });

    // A second receipt for the same ticket changes nothing.
    await asServiceRole(db, () =>
      db.query(`SELECT public.apply_push_ticket_receipt('ticket-1', 'ok', NULL)`),
    );
    const again = await queryRows<{ receipt_status: string }>(
      db,
      `SELECT receipt_status FROM public.notification_push_tickets WHERE ticket_id = 'ticket-1'`,
    );
    expect(again[0]?.receipt_status).toBe("error");
  });

  it("receipt RPC is service-role only", async () => {
    const res = await tryAsUser(
      db,
      IDS.customer,
      `SELECT public.apply_push_ticket_receipt('x', 'ok', NULL)`,
    );
    expect(res.ok).toBe(false);
  });
});

describe("email channel", () => {
  it("does not email notification types outside the list", async () => {
    await setEmail(IDS.customer, "parent@example.com");
    const id = await notify(IDS.customer, "booking_on_the_way");
    expect(await emailRow(id)).toBeUndefined();
  });

  it("marks no_email for synthetic phone addresses and queued for a real one", async () => {
    await setEmail(IDS.customer, "phone-201000000000@famio.local");
    const synthetic = await notify(IDS.customer, "booking_confirmed");
    expect((await emailRow(synthetic))?.status).toBe("no_email");

    await setEmail(IDS.customer, "Parent@Example.com");
    const real = await notify(IDS.customer, "booking_confirmed");
    expect((await emailRow(real))?.status).toBe("queued");
  });

  it("respects the email preference per type", async () => {
    await setEmail(IDS.customer, "parent@example.com");
    await setPrefs(IDS.customer, { booking_email: false, reminder_email: true });
    const booking = await notify(IDS.customer, "payment_received");
    const reminder = await notify(IDS.customer, "booking_reminder", "reminder");
    expect((await emailRow(booking))?.status).toBe("opted_out");
    expect((await emailRow(reminder))?.status).toBe("queued");
    await db.query(`DELETE FROM public.notification_preferences WHERE user_id = $1`, [
      IDS.customer,
    ]);
  });

  it("claims with the address and language, retries with backoff, then stops", async () => {
    await setEmail(IDS.customer, "parent@example.com");
    await db.query(
      `UPDATE public.notification_email_outbox SET status = 'sent' WHERE status = 'queued'`,
    );
    const id = await notify(IDS.customer, "wallet_lesson_refund");

    const claimed = await asServiceRole(db, () =>
      queryRows<{ id: string; to_email: string; locale: string; title_ar: string }>(
        db,
        `SELECT id, to_email, locale, title_ar FROM public.claim_notification_email_batch(25, 5)`,
      ),
    );
    expect(claimed).toHaveLength(1);
    expect(claimed[0]).toMatchObject({ to_email: "parent@example.com", title_ar: "عنوان" });
    expect(["ar", "en"]).toContain(claimed[0]!.locale);
    const rowId = claimed[0]!.id;

    for (let i = 1; i <= 4; i++) {
      await asServiceRole(db, () =>
        db.query(`SELECT public.complete_notification_email($1, 'retry', 'resend_503', NULL)`, [
          rowId,
        ]),
      );
      const row = await emailRow(id);
      expect(row).toMatchObject({ status: "failed", attempts: i, last_error_safe: "resend_503" });
    }
    await asServiceRole(db, () =>
      db.query(`SELECT public.complete_notification_email($1, 'retry', 'resend_503', NULL)`, [
        rowId,
      ]),
    );
    expect((await emailRow(id))?.status).toBe("dead");
  });

  it.each([
    ["the default plan", ""],
    ["hash joins", "SET LOCAL enable_nestloop = off;"],
    ["merge joins", "SET LOCAL enable_nestloop = off; SET LOCAL enable_hashjoin = off;"],
  ])("hands out the oldest due emails first with %s", async (_plan, planner) => {
    await setEmail(IDS.customer, "parent@example.com");
    await db.query(
      `UPDATE public.notification_email_outbox SET status = 'sent'
          WHERE status IN ('queued', 'failed', 'processing')`,
    );
    // Newest first in the table, so table order is the wrong answer. Two pairs are due
    // at the same moment.
    const minutesDue = [10, 20, 30, 30, 40, 50, 50, 60];
    const ids: string[] = [];
    for (const minutes of minutesDue) {
      const id = await notify(IDS.customer, "booking_confirmed");
      const row = await queryRows<{ id: string }>(
        db,
        `UPDATE public.notification_email_outbox
              SET next_attempt_at = date_trunc('hour', now()) - make_interval(mins => $2)
            WHERE notification_id = $1 RETURNING id::text`,
        [id, minutes],
      );
      ids.push(row[0]!.id);
    }
    const oldestFirst = ids
      .map((id, i) => ({ id, minutes: minutesDue[i]! }))
      .sort((a, b) => b.minutes - a.minutes || (a.id < b.id ? -1 : 1))
      .map((row) => row.id);

    const claimed = await asServiceRole(db, async () => {
      await db.exec(`DISCARD PLANS; ${planner}`);
      return queryRows<{ id: string }>(
        db,
        `SELECT id::text FROM public.claim_notification_email_batch(25, 5)`,
      );
    });
    expect(claimed.map((row) => row.id)).toEqual(oldestFirst);
  });

  it("the claim keeps its columns, grants and settings", async () => {
    const rows = await queryRows(
      db,
      `SELECT pg_get_function_result(oid) AS result, proacl::text AS acl, prosecdef AS secdef,
              proconfig::text AS config
         FROM pg_proc WHERE oid = 'public.claim_notification_email_batch(integer, integer)'::regprocedure`,
    );
    expect(rows).toEqual([
      {
        result:
          "TABLE(id uuid, notification_id uuid, recipient_user_id uuid, attempts integer, to_email text, " +
          "recipient_name text, locale text, type text, title_ar text, title_en text, body_ar text, " +
          "body_en text, deep_link text)",
        acl: "{postgres=X/postgres,service_role=X/postgres}",
        secdef: true,
        config: "{search_path=public}",
      },
    ]);
  });

  it("records a successful send", async () => {
    const id = await notify(IDS.customer, "booking_cancelled");
    const row = await emailRow(id);
    await asServiceRole(db, () =>
      db.query(`SELECT public.complete_notification_email($1, 'sent', NULL, 'msg_123')`, [row!.id]),
    );
    const after = await queryRows<{ status: string; provider_message_id: string }>(
      db,
      `SELECT status, provider_message_id FROM public.notification_email_outbox WHERE id = $1`,
      [row!.id],
    );
    expect(after[0]).toEqual({ status: "sent", provider_message_id: "msg_123" });
  });

  it("worker RPCs are not callable by signed-in users", async () => {
    for (const sql of [
      `SELECT * FROM public.claim_notification_email_batch(1, 5)`,
      `SELECT public.complete_notification_email(gen_random_uuid(), 'sent', NULL, NULL)`,
      `SELECT public.record_email_delivery_status(true, 'example.com')`,
      `SELECT public.famy_user_delivery_email('${IDS.customer}')`,
      `SELECT * FROM public.famy_campaign_audience('all')`,
    ]) {
      const res = await tryAsUser(db, IDS.adminUser, sql);
      expect(res.ok, sql).toBe(false);
    }
  });
});

describe("admin «الإشعارات»", () => {
  it("is admin only", async () => {
    for (const sql of [
      `SELECT public.admin_notification_log(NULL, NULL, NULL, NULL, 10, 0)`,
      `SELECT public.admin_notification_overview()`,
      `SELECT public.admin_send_test_notification()`,
    ]) {
      const res = await tryAsUser(db, IDS.customer, sql);
      expect(res.ok, sql).toBe(false);
    }
  });

  it("finds a recipient by a phone typed in Arabic digits", async () => {
    const phone = await queryRows<{ phone: string }>(
      db,
      `SELECT phone FROM public.profiles WHERE id = $1`,
      [IDS.customer],
    );
    const arabic = phone[0]!.phone.replace(/[0-9]/g, (d) => "٠١٢٣٤٥٦٧٨٩"[Number(d)]!);
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_notification_log('push', NULL, $1, NULL, 200, 0) AS log`,
      [arabic],
    );
    expect(res.ok, res.error).toBe(true);
    const log = res.rows![0]!.log as { total: number; rows: { recipient_id: string }[] };
    expect(log.total).toBeGreaterThan(0);
    expect(log.rows.every((r) => r.recipient_id === IDS.customer)).toBe(true);
  });

  it("the failures filter counts exactly what «مشاكل» counts", async () => {
    const since = new Date(Date.now() - 7 * 86_400_000).toISOString();
    const res = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT (public.admin_notification_log(NULL, 'failures', NULL, $1, 1, 0)->>'total')::int AS log_total,
              (SELECT failed_notifications FROM public.admin_monitoring_summary($1))::int AS card`,
      [since],
    );
    expect(res.ok, res.error).toBe(true);
    const row = res.rows![0] as { log_total: number; card: number };
    expect(row.card).toBeGreaterThan(0);
    expect(row.log_total).toBe(row.card);
  });

  it("sends a test through the real pipeline and limits it", async () => {
    await setEmail(IDS.adminUser, "admin@example.com");
    const first = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_send_test_notification() AS id`,
    );
    expect(first.ok, first.error).toBe(true);
    const id = first.rows![0]!.id as string;
    expect((await pushRow(id))?.status).toBe("queued");
    expect((await emailRow(id))?.status).toBe("queued");

    for (let i = 0; i < 4; i++) {
      expect(
        (await tryAsUser(db, IDS.adminUser, `SELECT public.admin_send_test_notification()`)).ok,
      ).toBe(true);
    }
    const limited = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_send_test_notification()`,
    );
    expect(limited.ok).toBe(false);
    expect(limited.error).toMatch(/TEST_NOTIFICATION_RATE_LIMIT/);
  });
});

describe("campaign segments", () => {
  it("previews the same audience the send uses, without admins", async () => {
    const preview = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_preview_campaign_audience('all') AS n`,
    );
    expect(preview.ok, preview.error).toBe(true);
    const audience = await queryRows<{ n: number; admins: number }>(
      db,
      `SELECT count(*)::int AS n,
              count(*) FILTER (WHERE public.has_role(u, 'admin'))::int AS admins
       FROM public.famy_campaign_audience('all') AS a(u)`,
    );
    expect(Number(preview.rows![0]!.n)).toBe(audience[0]!.n);
    expect(audience[0]!.admins).toBe(0);

    const babysitting = await queryRows<{ n: number }>(
      db,
      `SELECT count(*)::int AS n FROM public.famy_campaign_audience('providers_babysitting')`,
    );
    expect(babysitting[0]!.n).toBeGreaterThan(0);

    const bad = await tryAsUser(
      db,
      IDS.adminUser,
      `SELECT public.admin_preview_campaign_audience('everyone_else')`,
    );
    expect(bad.ok).toBe(false);
  });
});

/** The real route and the real queue functions; only Resend and the clock are stand-ins. */
describe("email worker route on the real queue", () => {
  type Handler = (ctx: { request: Request }) => Promise<Response>;
  const post = (Route.options.server as unknown as { handlers: { POST: Handler } }).handlers.POST;
  const sentKeys: string[] = [];
  let failNextComplete = false;
  let msPerSend = 0;
  let clockAhead = 0;
  let duringSend: (() => Promise<unknown>) | null = null;

  beforeAll(async () => {
    const run = async (sql: string, params: unknown[]) => {
      const query = () => queryRows<Record<string, unknown>>(db, sql, params);
      return { data: await asServiceRole(db, query), error: null };
    };
    Object.assign(supabaseAdmin, {
      rpc: async (fn: string, args: Record<string, unknown>) => {
        if (fn === "complete_notification_email" && failNextComplete) {
          failNextComplete = false;
          return { data: null, error: { message: "connection lost" } };
        }
        const names = Object.keys(args).map((name, i) => `${name} => $${i + 1}`);
        const res = await run(`SELECT * FROM public.${fn}(${names.join()})`, Object.values(args));
        const scalar = res.data[0] && fn in res.data[0];
        return scalar ? { data: res.data[0]![fn], error: null } : res;
      },
      from: (table: string) => ({
        // The booking lookup: these notifications have no booking.
        select: () => ({
          in: () => ({ not: () => ({ abortSignal: async () => ({ data: [], error: null }) }) }),
        }),
        update: (values: Record<string, unknown>) => ({
          in: (idColumn: string, ids: string[]) => ({
            eq: (column: string, value: string) => {
              const set = Object.keys(values).map((name, i) => `${name} = $${i + 3}`);
              return run(
                `UPDATE public.${table} SET ${set.join()}
                  WHERE ${idColumn} = ANY($1::uuid[]) AND ${column} = $2`,
                [ids, value, ...Object.values(values)],
              );
            },
          }),
        }),
      }),
    });
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("RESEND_FROM_EMAIL", "Famy <notifications@famy.example>");
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      sentKeys.push(new Headers(init.headers).get("Idempotency-Key")!);
      clockAhead += msPerSend;
      await duringSend?.();
      return Response.json({ id: `msg_${sentKeys.length}` });
    });
    const realNow = Date.now;
    vi.spyOn(Date, "now").mockImplementation(() => realNow() + clockAhead);
    await setEmail(IDS.customer, "parent@example.com");
  });

  afterAll(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  /** Leaves exactly `count` new emails due. */
  async function queueEmails(count: number): Promise<string[]> {
    await db.query(`UPDATE public.notification_email_outbox SET status = 'sent'`);
    sentKeys.length = 0;
    const ids: string[] = [];
    while (ids.length < count) ids.push(await notify(IDS.customer, "booking_confirmed"));
    return ids;
  }

  async function callWorker() {
    const [ticket] = await queryRows<{ id: string }>(
      db,
      `INSERT INTO public.notification_email_worker_tickets DEFAULT VALUES RETURNING id`,
    );
    const request = new Request("https://famy.test/api/notifications/email-worker", {
      method: "POST",
      body: JSON.stringify({ ticket: ticket!.id }),
    });
    const res = await post({ request });
    return { status: res.status, body: await res.json() };
  }

  it("a run out of time gives unsent rows back: due now, no attempt counted", async () => {
    const ids = await queueEmails(4);
    msPerSend = 10_000;
    const first = await callWorker();
    msPerSend = 0;
    expect(first).toMatchObject({ status: 200, body: { claimed: 4, sent: 2, released: 2 } });
    const rows = await Promise.all(ids.map((id) => emailRow(id)));
    expect(rows.map((r) => `${r!.status} ${r!.attempts}`).sort()).toEqual([
      "queued 0",
      "queued 0",
      "sent 1",
      "sent 1",
    ]);

    expect(await callWorker()).toMatchObject({ status: 200, body: { claimed: 2, sent: 2 } });
    expect(new Set(sentKeys).size).toBe(4);
  });

  it("giving rows back leaves a row that was sent meanwhile alone", async () => {
    const ids = await queueEmails(3);
    msPerSend = 20_000;
    let sentElsewhere: string | undefined;
    duringSend = async () => {
      sentElsewhere = ids.find((id) => !sentKeys[0]!.includes(id))!;
      await db.query(
        `UPDATE public.notification_email_outbox SET status = 'sent' WHERE notification_id = $1`,
        [sentElsewhere],
      );
    };
    const run = await callWorker();
    duringSend = null;
    msPerSend = 0;
    expect(run.body).toMatchObject({ claimed: 3, sent: 1, released: 2 });
    expect((await emailRow(sentElsewhere!))?.status).toBe("sent");
    const statuses = await Promise.all(ids.map(async (id) => (await emailRow(id))!.status));
    expect(statuses.sort()).toEqual(["queued", "sent", "sent"]);
  });

  it("slow sends in a backlog still go out oldest first", async () => {
    const ids = await queueEmails(30);
    // The last one written is the oldest due, and with table statistics the claim
    // returns table order, so only a small batch keeps the oldest from waiting.
    for (const [i, id] of ids.entries()) {
      await db.query(
        `UPDATE public.notification_email_outbox
            SET next_attempt_at = now() - make_interval(mins => $2) WHERE notification_id = $1`,
        [id, i + 1],
      );
    }
    await db.exec("ANALYZE public.notification_email_outbox");
    msPerSend = 2_000;
    const run = await callWorker();
    msPerSend = 0;
    expect(run.body).toMatchObject({ sent: 10 });
    const sent = ids.filter((id) => sentKeys.some((key) => key.includes(id)));
    expect(sent).toEqual(ids.slice(-10));
  });

  it("a send that could not be recorded is claimed again and repeats the same request", async () => {
    const [id] = await queueEmails(1);
    failNextComplete = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await callWorker()).status).toBe(500);
    log.mockRestore();
    expect(await emailRow(id!)).toMatchObject({ status: "processing", attempts: 0 });

    // Held for five minutes, in case the first run is still working on it.
    expect((await callWorker()).body).toMatchObject({ claimed: 0 });
    await db.query(
      `UPDATE public.notification_email_outbox
          SET processing_started_at = processing_started_at - interval '5 minutes'
        WHERE notification_id = $1`,
      [id],
    );
    expect(await callWorker()).toMatchObject({ status: 200, body: { claimed: 1, sent: 1 } });
    expect(await emailRow(id!)).toMatchObject({ status: "sent", attempts: 1 });
    // The same key, so Resend answers for the first email instead of sending a second one.
    expect(sentKeys).toHaveLength(2);
    expect(sentKeys[1]).toBe(sentKeys[0]);
  });
});
