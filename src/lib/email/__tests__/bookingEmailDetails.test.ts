import { describe, expect, it, vi } from "vitest";
import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import {
  bookingEmailDetailRows,
  loadBookingEmailFacts,
  type BookingEmailFacts,
} from "../bookingEmailDetails";
import {
  classifySendFailure,
  runEmailWorker,
  type ClaimedEmailRow,
  type EmailWorkerDeps,
} from "../notificationEmailWorker.server";

const ORIGIN = "https://famyeg.com";
// 3 December 2026 15:00 UTC is 5:00 PM in Cairo (UTC+2 in winter).
const FACTS: BookingEmailFacts = {
  serviceNameAr: "تحفيظ قرآن",
  serviceNameEn: "Quran memorization",
  startAt: "2026-12-03T15:00:00+00:00",
};
const WHEN_AR = "الخميس 3 ديسمبر، 5:00 م";
const WHEN_EN = "Thursday, December 3, 5:00 PM";

function row(overrides: Partial<ClaimedEmailRow> = {}): ClaimedEmailRow {
  return {
    id: "row-1",
    notification_id: "n-1",
    recipient_user_id: "u-1",
    attempts: 0,
    to_email: "parent@example.com",
    recipient_name: "منى أحمد",
    locale: "ar",
    type: "payment_received",
    title_ar: "تم الدفع",
    title_en: "Payment received",
    body_ar: "تم تأكيد دفع حجزك",
    body_en: "Your payment for this booking is confirmed.",
    deep_link: "/booking/abc",
    ...overrides,
  };
}

async function sendOne(
  claimed: ClaimedEmailRow,
  loader?: EmailWorkerDeps["bookingFactsFor"],
  report?: EmailWorkerDeps["reportDetailsProblem"],
): Promise<Parameters<EmailWorkerDeps["send"]>[0]> {
  const batches = [[claimed], []];
  const send = vi.fn<EmailWorkerDeps["send"]>(async () => ({ ok: true, id: "msg_1" }));
  const complete = vi.fn<EmailWorkerDeps["complete"]>(async () => {});
  await runEmailWorker({
    claimBatch: async () => batches.shift() ?? [],
    complete,
    release: async () => {},
    recordStatus: async () => {},
    send,
    env: { apiKey: "re_test", from: "Famy <n@famy.example>", siteOrigin: ORIGIN },
    bookingFactsFor: loader,
    reportDetailsProblem: report,
  });
  expect(complete).toHaveBeenCalledWith("row-1", "sent", null, "msg_1");
  return send.mock.calls[0]![0];
}

/** Every booking and payment type that `famy_email_preference_for_type` sends by email. */
const EMAILED_BOOKING_TYPES = [
  "booking_request",
  "booking_confirmed",
  "booking_declined",
  "booking_expired",
  "booking_cancelled",
  "booking_cancelled_by_you",
  "booking_reminder",
  "payment_received",
  "wallet_credited",
  "wallet_lesson_refund",
  "lesson_report_ready",
  "reschedule_requested",
  "reschedule_accepted",
  "reschedule_rejected",
  "reschedule_cancelled",
];

const RESCHEDULE_FACTS_LOADER = async () =>
  new Map<string, BookingEmailFacts>([
    [
      "n-1",
      {
        ...FACTS,
        reschedule: {
          originalStartAt: "2026-12-03T15:00:00+00:00",
          proposedStartAt: "2026-12-05T16:30:00+00:00",
        },
      },
    ],
  ]);

describe("booking emails say which booking", () => {
  it.each(EMAILED_BOOKING_TYPES)(
    "%s: Arabic email has the service and Cairo time",
    async (type) => {
      const factsLoader =
        type === "reschedule_requested" || type === "reschedule_accepted"
          ? RESCHEDULE_FACTS_LOADER
          : async () => new Map([["n-1", FACTS]]);
      const email = await sendOne(row({ type }), factsLoader);
      expect(email.html).toContain("تحفيظ قرآن");
      expect(email.text).toContain("الخدمة: تحفيظ قرآن");
      if (type === "reschedule_requested" || type === "reschedule_accepted") {
        expect(email.text).toContain("الموعد الجديد:");
        expect(email.text).toContain("السبت 5 ديسمبر، 6:30 م");
      } else {
        expect(email.html).toContain(WHEN_AR);
        expect(email.text).toContain(`الموعد: ${WHEN_AR}`);
      }
      // The compact English section names the booking too.
      expect(email.html).toContain("Quran memorization");
      expect(email.html).toContain(WHEN_EN);
    },
  );

  it.each(EMAILED_BOOKING_TYPES)(
    "%s: English email has the service and Cairo time",
    async (type) => {
      const factsLoader =
        type === "reschedule_requested" || type === "reschedule_accepted"
          ? RESCHEDULE_FACTS_LOADER
          : async () => new Map([["n-1", FACTS]]);
      const email = await sendOne(row({ type, locale: "en", recipient_name: "Mona" }), factsLoader);
      expect(email.text).toContain("Service: Quran memorization");
      if (type === "reschedule_requested" || type === "reschedule_accepted") {
        expect(email.text).toContain("New time: Saturday, December 5, 6:30 PM");
      } else {
        expect(email.text).toContain(`Date and time: ${WHEN_EN}`);
        expect(email.html).toContain(WHEN_EN);
      }
      expect(email.html).not.toMatch(/[\u0600-\u06FF]/);
    },
  );

  it("still sends today's text when the details cannot be read or do not exist", async () => {
    const today = await sendOne(row());
    const failed = await sendOne(row(), async () => {
      throw new Error("bookings_read_failed");
    });
    const missing = await sendOne(row(), async () => new Map());
    expect(failed).toEqual(today);
    expect(missing).toEqual(today);
    expect(today.html).toContain("تم تأكيد دفع حجزك");
    expect(today.text).not.toContain("الخدمة:");
  });

  it("uses summer time in Cairo and leaves out what is unknown", () => {
    const summer = { ...FACTS, startAt: "2026-07-02T15:00:00Z" };
    expect(bookingEmailDetailRows(summer, "booking_confirmed", "en")[1]!.value).toBe(
      "Thursday, July 2, 6:00 PM",
    );
    expect(
      bookingEmailDetailRows(
        { serviceNameAr: null, serviceNameEn: " ", startAt: "not a date" },
        "booking_confirmed",
        "ar",
      ),
    ).toEqual([]);
  });

  it("a reschedule shows the new time and the old one", async () => {
    const moved: BookingEmailFacts = {
      ...FACTS,
      reschedule: {
        originalStartAt: "2026-12-03T15:00:00Z",
        proposedStartAt: "2026-12-05T16:30:00Z",
      },
    };
    const requested = await sendOne(
      row({ type: "reschedule_requested" }),
      async () => new Map([["n-1", moved]]),
    );
    expect(requested.text).toContain("الموعد الجديد: السبت 5 ديسمبر، 6:30 م");
    expect(requested.text).toContain(`الموعد الحالي: ${WHEN_AR}`);

    const accepted = await sendOne(
      row({ type: "reschedule_accepted", locale: "en" }),
      async () => new Map([["n-1", { ...moved, startAt: "2026-12-05T16:30:00Z" }]]),
    );
    expect(accepted.text).toContain("New time: Saturday, December 5, 6:30 PM");
    expect(accepted.text).toContain(`Previous time: ${WHEN_EN}`);

    const rejected = bookingEmailDetailRows(moved, "reschedule_rejected", "en");
    expect(rejected.map((r) => r.label)).toEqual(["Service", "Date and time", "Proposed time"]);
    expect(rejected[1]!.value).toBe(WHEN_EN);
  });
});

/** Minimal PostgREST stand-in: records what each table was asked for. */
function fakeAdmin(tables: Record<string, { data: unknown; error: unknown }>) {
  const selected: Record<string, string> = {};
  const client = {
    from: (table: string) => {
      const builder = {
        select: (columns: string) => {
          selected[table] = columns;
          return builder;
        },
        in: () => builder,
        not: () => builder,
        abortSignal: async () => tables[table] ?? { data: [], error: null },
      };
      return builder;
    },
  };
  return { admin: client as unknown as SupabaseClient<Database>, selected };
}

describe("loadBookingEmailFacts", () => {
  it("joins the notification to its booking, service and reschedule request", async () => {
    const { admin, selected } = fakeAdmin({
      notifications: {
        data: [
          { id: "n-1", type: "payment_received", booking_id: "b-1", payload: {} },
          {
            id: "n-2",
            type: "reschedule_requested",
            booking_id: "b-1",
            payload: { request_id: "r-1" },
          },
          { id: "n-3", type: "booking_confirmed", booking_id: "b-gone", payload: {} },
        ],
        error: null,
      },
      bookings: {
        data: [
          {
            id: "b-1",
            start_at: FACTS.startAt,
            service: { name_ar: FACTS.serviceNameAr, name_en: FACTS.serviceNameEn },
          },
        ],
        error: null,
      },
      booking_reschedule_requests: {
        data: [
          {
            id: "r-1",
            booking_id: "b-1",
            original_start_at: "2026-12-03T15:00:00Z",
            proposed_start_at: "2026-12-05T16:30:00Z",
          },
        ],
        error: null,
      },
    });
    const facts = await loadBookingEmailFacts(admin, ["n-1", "n-2", "n-3"]);
    expect(facts.get("n-1")).toEqual({ ...FACTS, reschedule: null });
    expect(facts.get("n-2")?.reschedule?.proposedStartAt).toBe("2026-12-05T16:30:00Z");
    expect(facts.has("n-3")).toBe(false);
    // Never reads an address, a phone number, notes, care details or a name.
    expect(selected.bookings).toBe("id, start_at, service:services(name_ar, name_en)");
    expect(selected).not.toHaveProperty("profiles");
  });

  it("reports a failed read by code, without the database message", async () => {
    const booking = { id: "n-1", type: "reschedule_requested", booking_id: "b-1" };
    const notifications = { data: [{ ...booking, payload: { request_id: "r-1" } }], error: null };
    const failure = { data: null, error: { message: "secret detail" } };
    const read = async (tables: Parameters<typeof fakeAdmin>[0]) => {
      const codes: string[] = [];
      const facts = await loadBookingEmailFacts(fakeAdmin(tables).admin, ["n-1"], (code) => {
        codes.push(code);
      });
      return { codes, size: facts.size };
    };
    expect(await read({ notifications: failure })).toEqual({
      codes: ["notifications_read_failed"],
      size: 0,
    });
    expect(await read({ notifications, bookings: failure })).toEqual({
      codes: ["bookings_read_failed"],
      size: 0,
    });
    expect(await read({ notifications })).toEqual({ codes: ["booking_missing"], size: 0 });
    const service = { name_ar: "x", name_en: "x" };
    const bookings = { data: [{ id: "b-1", start_at: FACTS.startAt, service }], error: null };
    // The booking's own time is still shown when only the reschedule read fails.
    expect(await read({ notifications, bookings, booking_reschedule_requests: failure })).toEqual({
      codes: ["reschedule_read_failed"],
      size: 1,
    });
  });
});

describe("a missing lookup leaves a trace and a retry is never a false failure", () => {
  it("reports the problem once per batch with no personal data", async () => {
    const report = vi.fn<NonNullable<EmailWorkerDeps["reportDetailsProblem"]>>(async () => {});
    const claimed = row();
    await sendOne(
      claimed,
      async () => {
        throw new Error(`failed for ${claimed.to_email}`);
      },
      report,
    );
    expect(report.mock.calls).toEqual([
      ["Booking details missing from emails: lookup_failed (batch of 1)"],
    ]);
    // A monitoring failure does not stop the email either.
    await sendOne(
      claimed,
      async (_ids, problem) => {
        problem("bookings_read_failed");
        return new Map();
      },
      async () => {
        throw new Error("down");
      },
    );
  });

  it("same message keeps its key; a changed message gets a new one", async () => {
    const withDetails = async () => new Map([["n-1", FACTS]]);
    const first = await sendOne(row(), withDetails);
    const repeat = await sendOne(row({ attempts: 1 }), withDetails);
    const changed = await sendOne(row({ attempts: 1 }), async () => new Map());
    expect(repeat.idempotencyKey).toBe(first.idempotencyKey);
    expect(changed.idempotencyKey).not.toBe(first.idempotencyKey);
    expect(first.idempotencyKey.length).toBeLessThanOrEqual(256);
    expect(classifySendFailure(409).result).toBe("retry");
  });
});
