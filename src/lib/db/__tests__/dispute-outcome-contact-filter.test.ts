import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import {
  bookingStatus,
  createBookingLifecycleDb,
  expectRejected,
  IDS,
  queryRows,
  seedLifecycleBooking,
  tryAsUser,
  updateBookingStatus,
} from "./booking-lifecycle.harness";

/**
 * 20261210150000_dispute_outcome_and_contact_filter:
 * 1) closing a dispute must settle the booking (no booking left in disputed);
 * 2) the chat contact filter blocks phone-like runs (Arabic digits included)
 *    and lets dates and times through.
 */
let db: PGlite;

beforeAll(async () => {
  db = await createBookingLifecycleDb();
}, 180_000);

afterAll(async () => {
  await db?.close();
});

async function disputedBooking(): Promise<{ bookingId: string; disputeId: string }> {
  const { bookingId } = await seedLifecycleBooking(db);
  await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
  await updateBookingStatus(db, IDS.providerUser, bookingId, "on_the_way");
  await updateBookingStatus(db, IDS.providerUser, bookingId, "arrived");
  await updateBookingStatus(db, IDS.customer, bookingId, "in_progress");
  const opened = await tryAsUser(
    db,
    IDS.customer,
    `SELECT public.open_booking_dispute(
       $1::uuid, 'quality issue', 'Service quality did not match what was agreed for this booking.', '{}'::text[]
     ) AS id`,
    [bookingId],
  );
  expect(opened.error).toBeUndefined();
  expect(await bookingStatus(db, bookingId)).toBe("disputed");
  return { bookingId, disputeId: String(opened.rows?.[0]?.id) };
}

const resolveDispute = (
  disputeId: string,
  status: "info_requested" | "resolved" | "rejected",
  bookingOutcome: "completed" | "cancelled" | null,
  notes: string | null = "تمت المراجعة",
) =>
  tryAsUser(db, IDS.adminUser, `SELECT public.admin_resolve_dispute($1::uuid, $2, $3, $4) AS id`, [
    disputeId,
    status,
    notes,
    bookingOutcome,
  ]);

async function disputeStatus(disputeId: string): Promise<string | undefined> {
  const rows = await queryRows<{ status: string }>(
    db,
    `SELECT status FROM public.disputes WHERE id = $1`,
    [disputeId],
  );
  return rows[0]?.status;
}

describe("admin_resolve_dispute requires a booking outcome to close", () => {
  it("rejects resolve and reject without an outcome and keeps the dispute open", async () => {
    const { bookingId, disputeId } = await disputedBooking();
    expectRejected(
      await resolveDispute(disputeId, "resolved", null),
      /booking outcome .* is required/i,
      "resolve without outcome",
    );
    expectRejected(
      await resolveDispute(disputeId, "rejected", null),
      /booking outcome .* is required/i,
      "reject without outcome",
    );
    expect(await disputeStatus(disputeId)).toBe("open");
    expect(await bookingStatus(db, bookingId)).toBe("disputed");
  });

  it("still allows info_requested without an outcome", async () => {
    const { bookingId, disputeId } = await disputedBooking();
    const res = await resolveDispute(disputeId, "info_requested", null, null);
    expect(res.error).toBeUndefined();
    expect(await disputeStatus(disputeId)).toBe("info_requested");
    expect(await bookingStatus(db, bookingId)).toBe("disputed");
  });

  it("resolve with completed moves the booking out of disputed", async () => {
    const { bookingId, disputeId } = await disputedBooking();
    const res = await resolveDispute(disputeId, "resolved", "completed");
    expect(res.error).toBeUndefined();
    expect(await disputeStatus(disputeId)).toBe("resolved");
    expect(await bookingStatus(db, bookingId)).toBe("completed");
  });

  it("reject with cancelled moves the booking out of disputed", async () => {
    const { bookingId, disputeId } = await disputedBooking();
    const res = await resolveDispute(disputeId, "rejected", "cancelled");
    expect(res.error).toBeUndefined();
    expect(await disputeStatus(disputeId)).toBe("rejected");
    expect(await bookingStatus(db, bookingId)).toBe("cancelled");
  });

  it("still rejects an outcome outside completed/cancelled and on info_requested", async () => {
    const { disputeId } = await disputedBooking();
    expectRejected(
      await tryAsUser(
        db,
        IDS.adminUser,
        `SELECT public.admin_resolve_dispute($1::uuid, 'resolved', 'x', 'no_show') AS id`,
        [disputeId],
      ),
      /invalid booking resolution status/i,
      "bad outcome",
    );
    expectRejected(
      await resolveDispute(disputeId, "info_requested", "completed"),
      /only be set when resolving or rejecting/i,
      "outcome on info_requested",
    );
  });

  it("keeps the function SECURITY DEFINER, admin-only and not executable by anon", async () => {
    const rows = await queryRows<{ secdef: boolean; anon: boolean; auth: boolean }>(
      db,
      `SELECT p.prosecdef AS secdef,
              has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
              has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth
         FROM pg_proc p
        WHERE p.oid = 'public.admin_resolve_dispute(uuid, text, text, text)'::regprocedure`,
    );
    expect(rows[0]).toEqual({ secdef: true, anon: false, auth: true });
    const { disputeId } = await disputedBooking();
    expectRejected(
      await tryAsUser(
        db,
        IDS.customer,
        `SELECT public.admin_resolve_dispute($1::uuid, 'resolved', 'x', 'completed') AS id`,
        [disputeId],
      ),
      /admin authorization required/i,
      "customer cannot resolve",
    );
  });
});

describe("messages_block_contact phone-like filter", () => {
  let conversationId: string;

  beforeAll(async () => {
    const { bookingId } = await seedLifecycleBooking(db);
    await updateBookingStatus(db, IDS.providerUser, bookingId, "confirmed");
    const rows = await queryRows<{ id: string }>(
      db,
      `SELECT id FROM public.conversations WHERE booking_id = $1`,
      [bookingId],
    );
    expect(rows.length).toBe(1);
    conversationId = rows[0]!.id;
  });

  const send = (body: string) =>
    tryAsUser(
      db,
      IDS.customer,
      `INSERT INTO public.messages (conversation_id, body) VALUES ($1::uuid, $2) RETURNING id`,
      [conversationId, body],
    );

  it.each([
    ["normal phone", "رقمي 01012345678"],
    ["spaced phone", "كلمني على 010 1234 5678"],
    ["dashed international phone", "+20-10-1234-5678"],
    ["dotted phone", "010.1234.5678"],
    ["Arabic-Indic digits phone", "رقمي ٠١٠١٢٣٤٥٦٧٨"],
    ["Extended Arabic-Indic digits phone", "رقمي ۰۱۰۱۲۳۴۵۶۷۸"],
    ["spaced Arabic-Indic phone", "٠١٠ ١٢٣٤ ٥٦٧٨"],
    ["email", "راسلني على someone@example.com"],
  ])("blocks %s", async (_label, body) => {
    expectRejected(await send(body), /contact_masked/, `blocked: ${body}`);
  });

  it.each([
    ["date and time", "الساعة 10:30 يوم 12/12/2026"],
    ["Arabic-digit date and time", "الساعة ١٠:٣٠ يوم ١٢/١٢/٢٠٢٦"],
    ["prices", "السعر 350 جنيه والخصم 50"],
    ["short code", "رقم الحجز 1234567"],
    ["plain text", "مرحبا، سأصل بعد قليل"],
  ])("allows %s", async (_label, body) => {
    const res = await send(body);
    expect(res.error).toBeUndefined();
    expect(res.ok).toBe(true);
  });

  it("keeps the same error code for blocked messages", async () => {
    const res = await tryAsUser(
      db,
      IDS.customer,
      `DO $$
       BEGIN
         INSERT INTO public.messages (conversation_id, body) VALUES ('${conversationId}'::uuid, '01012345678');
       EXCEPTION WHEN check_violation THEN
         RAISE EXCEPTION 'caught check_violation: %', SQLERRM;
       END $$`,
    );
    expectRejected(res, /caught check_violation: contact_masked/, "errcode check_violation");
  });
});
