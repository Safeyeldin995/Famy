/** The push worker reads Expo receipts: what it writes about a ticket must be true. */
import fs from "node:fs";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { buildExpoPushMessages } from "../../../../supabase/functions/send-push-notifications/expo-push";

const { createClient } = vi.hoisted(() => ({ createClient: vi.fn() }));
vi.mock("npm:@supabase/supabase-js@2", () => ({ createClient }));
vi.mock("npm:web-push@3.6.7", () => ({ default: { setVapidDetails: () => {} } }));

const HOUR = 3_600_000;
let receipts: Record<string, unknown>;
let tickets: { ticket_id: string; created_at: string }[];
let applied: unknown[];
let updated: unknown[];
let due: unknown[];
let rows: Record<string, unknown>;
let sent: { data: unknown }[];
let handler: (request: Request) => Promise<Response>;

beforeEach(async () => {
  vi.resetModules();
  receipts = {};
  tickets = [];
  applied = [];
  updated = [];
  due = [];
  rows = {};
  sent = [];
  createClient.mockReturnValue({
    rpc: async (name: string, args: unknown) => {
      if (name === "apply_push_ticket_receipt") applied.push(args);
      if (name === "claim_notification_outbox_batch") return { data: due, error: null };
      return { data: name === "get_notification_worker_secret" ? "s" : [], error: null };
    },
    from: (table: string) => {
      const query: Record<string, unknown> = {
        then: (resolve: (r: unknown) => unknown) =>
          resolve({ data: rows[table] ?? tickets, error: null }),
        maybeSingle: async () => ({ data: rows[table] ?? null, error: null }),
        upsert: async () => ({ error: null }),
        update: (values: unknown) => (updated.push(values), query),
      };
      for (const name of ["select", "is", "eq", "lte", "order", "limit"]) query[name] = () => query;
      return query;
    },
  });
  vi.stubGlobal("Deno", {
    env: { get: (name: string) => (name === "SUPABASE_URL" ? "https://example.test" : undefined) },
    serve: (callback: typeof handler) => void (handler = callback),
  });
  vi.stubGlobal("fetch", async (url: string, init: { body: string }) => {
    if (!url.endsWith("/push/send")) return Response.json({ data: receipts });
    sent.push(...JSON.parse(init.body));
    return Response.json({ data: sent.map((_, i) => ({ status: "ok", id: `ticket-${i}` })) });
  });
  const workerPath = "../../../../supabase/functions/send-push-notifications/index.ts";
  await import(workerPath);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

async function run(ageHours: number) {
  tickets = [{ ticket_id: "t1", created_at: new Date(Date.now() - ageHours * HOUR).toISOString() }];
  const response = await handler(
    new Request("https://example.test", { method: "POST", headers: { "x-worker-secret": "s" } }),
  );
  expect(response.status).toBe(200);
}

it("records what the receipt says", async () => {
  receipts = { t1: { status: "error", details: { error: "InvalidCredentials" } } };
  await run(1);
  expect(applied).toEqual([
    { p_ticket_id: "t1", p_status: "error", p_error_code: "InvalidCredentials" },
  ]);
});

it("asks again while a receipt is missing", async () => {
  await run(1);
  expect(applied).toEqual([]);
  expect(updated).toEqual([]);
});

it("never records a delivery when Expo no longer holds the receipt", async () => {
  await run(25);
  expect(applied).toEqual([]);
  expect(updated).toEqual([{ checked_at: expect.any(String) }]);
});

it("says who the push is for, so another account on the phone never opens it", () => {
  const [message] = buildExpoPushMessages(["t"], "a", "b", "/x", "tag", "user-1");
  expect(message?.data).toEqual({ deepLink: "/x", tag: "tag", recipient: "user-1" });
});

it("sends Expo the id of the account the notification belongs to", async () => {
  due = [{ id: "outbox-1", notification_id: "notif-1", recipient_user_id: "user-1", attempts: 0 }];
  rows = {
    notifications: { title_en: "T", title_ar: "T", deep_link: "/booking/b1" },
    push_subscriptions: [],
    device_push_tokens: [{ token: "fixture-token" }],
  };
  await run(1);
  expect(sent.map((message) => message.data)).toEqual([
    { deepLink: "/booking/b1", tag: "notif-1", recipient: "user-1" },
  ]);
});

it("sends to the Android channel the app creates", () => {
  const [message] = buildExpoPushMessages(["t"], "a", "b", "/", "tag", "user-1");
  const app = fs.readFileSync("mobile/src/lib/push.tsx", "utf8");
  expect(app).toContain(`setNotificationChannelAsync("${message?.channelId}"`);
});
