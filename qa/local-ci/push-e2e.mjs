#!/usr/bin/env node
/**
 * Emulator runs only (mobile-maestro.yml, backend ci-local, flows 29-push-*).
 *
 * The server side of one real push: the seeded provider writes to the customer, the database
 * trigger queues the notification, the real worker (supabase/functions/send-push-notifications,
 * served by the local stack) sends it through Expo and FCM to the emulator, and the same worker
 * reads Expo's receipt. loadLocalCiEnv refuses any stack that is not loopback, and the only
 * registered device is this emulator.
 *
 * Usage: node qa/local-ci/push-e2e.mjs <command>
 *   prepare              set the worker secret, wait for the worker, empty the queue
 *   wait-token           wait until the app registered an Expo token for the customer
 *   send <label> <text>  one chat message from the provider, sent as one push
 *   receipts             wait until Expo's receipt of every push above is ok
 *
 * A push token lets anyone notify that phone, so it is never printed.
 */
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "./env.mjs";
import { LOCAL_CI_PASSWORD, LOCAL_CI_STATE_DIR } from "./fixtures.mjs";

const SENT_FILE = path.resolve(LOCAL_CI_STATE_DIR, "push-e2e.json");
const TOKEN_WAIT_MS = 120_000;
/** Expo says most receipts are ready within 15 minutes; most come within one. */
const RECEIPT_WAIT_MS = 16 * 60_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** What each error code means for the person reading the run. */
export function explainPushError(code) {
  const known = {
    InvalidCredentials:
      "Expo has no usable FCM V1 key for com.famy.app (docs/launch/push-proof.md)",
    MismatchSenderId:
      "the FCM V1 key and google-services.json are from different Firebase projects",
    DeviceNotRegistered: "FCM does not know this app install any more",
    expo_http_401: "Expo enhanced push security is on and the worker has no EXPO_ACCESS_TOKEN",
    expo_http_403: "Expo enhanced push security is on and the worker has no EXPO_ACCESS_TOKEN",
    expo_request_error: "the worker could not reach exp.host",
  };
  const plain = String(code ?? "unknown").replace(/^receipt:/, "");
  return known[plain] ? `${plain}: ${known[plain]}` : plain;
}

/** null when the push really went out, else why not. */
export function sendProblem(outbox) {
  if (outbox?.status === "sent" && outbox.delivery?.expo_ok === 1) return null;
  if (outbox?.status === "no_device") return "the worker found no registered device";
  return `outbox ${outbox?.status ?? "missing"}: ${explainPushError(outbox?.last_error_safe)}`;
}

function must({ data, error }, what) {
  if (error) throw new Error(`${what}: ${error.message}`);
  return data;
}

const options = { auth: { autoRefreshToken: false, persistSession: false } };
let admin;

async function runWorker() {
  const secret = must(await admin.rpc("get_notification_worker_secret"), "worker secret");
  const res = await fetch(
    `${process.env.LOCAL_SUPABASE_URL}/functions/v1/send-push-notifications`,
    { method: "POST", headers: { "x-worker-secret": secret }, body: "{}" },
  );
  if (!res.ok) throw new Error(`the push worker answered HTTP ${res.status}`);
  return res.json();
}

async function customerId() {
  const file = path.resolve(LOCAL_CI_STATE_DIR, "seed.json");
  return JSON.parse(fs.readFileSync(file, "utf8")).users.customer;
}

async function prepare() {
  execFileSync(
    "psql",
    [
      "--no-psqlrc",
      "-X",
      "-q",
      "-v",
      "ON_ERROR_STOP=1",
      process.env.LOCAL_DB_URL,
      "-c",
      `DO $$ BEGIN
         IF NOT EXISTS (SELECT 1 FROM vault.secrets WHERE name = 'notification_worker_secret') THEN
           PERFORM vault.create_secret(gen_random_uuid()::text || gen_random_uuid()::text, 'notification_worker_secret');
         END IF;
       END $$;`,
    ],
    { stdio: ["ignore", "ignore", "inherit"] },
  );
  // The first call downloads the worker's packages.
  let result;
  for (let i = 0; ; i++) {
    try {
      result = await runWorker();
      break;
    } catch (error) {
      if (i === 30) throw error;
      await sleep(3000);
    }
  }
  // Seeding queued notifications nobody has a device for yet.
  while (result.processed > 0) result = await runWorker();
  fs.writeFileSync(SENT_FILE, "[]", { mode: 0o600 });
  console.log("[push] the worker answers and its queue is empty");
}

async function waitToken() {
  const user = await customerId();
  for (const end = Date.now() + TOKEN_WAIT_MS; Date.now() < end; await sleep(2000)) {
    const rows = must(
      await admin
        .from("device_push_tokens")
        .select("platform")
        .eq("user_id", user)
        .is("revoked_at", null),
      "device_push_tokens",
    );
    if (rows.length > 1) throw new Error(`${rows.length} devices registered; expected this one only`);
    if (rows.length === 1) {
      console.log(`[push] the app registered an Expo token (${rows[0].platform})`);
      return;
    }
  }
  throw new Error("the app registered no Expo token (see the ReactNativeJS lines in logcat)");
}

async function send(label, text) {
  if (!label || !text) throw new Error("usage: send <label> <text>");
  const user = await customerId();
  const [conversation] = must(
    await admin
      .from("conversations")
      .select("id, provider_user_id, bookings!inner(status)")
      .eq("customer_id", user)
      .eq("bookings.status", "confirmed")
      .limit(1),
    "conversations",
  );
  if (!conversation) throw new Error("the customer has no conversation on a confirmed booking");

  // As the provider, through RLS, exactly like the app's composer.
  const account = must(await admin.auth.admin.getUserById(conversation.provider_user_id), "user");
  const provider = createClient(
    process.env.LOCAL_SUPABASE_URL,
    process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY,
    options,
  );
  must(
    await provider.auth.signInWithPassword({
      email: account.user.email,
      password: LOCAL_CI_PASSWORD,
    }),
    "provider sign-in",
  );
  const startedAt = new Date(Date.now() - 1000).toISOString();
  must(
    await provider.from("messages").insert({
      conversation_id: conversation.id,
      sender_id: conversation.provider_user_id,
      sender_role: "provider",
      body: text,
    }),
    "chat message",
  );
  const [notification] = must(
    await admin
      .from("notifications")
      .select("id, deep_link")
      .eq("user_id", user)
      .eq("type", "chat_message")
      .gte("created_at", startedAt)
      .order("created_at", { ascending: false })
      .limit(1),
    "notifications",
  );
  if (notification?.deep_link !== `/messages/${conversation.id}`) {
    throw new Error("the message made no notification that opens its conversation");
  }

  await runWorker();
  const outbox = must(
    await admin
      .from("notification_outbox")
      .select("id, status, last_error_safe, delivery")
      .eq("notification_id", notification.id)
      .single(),
    "notification_outbox",
  );
  const problem = sendProblem(outbox);
  if (problem) throw new Error(problem);
  const sent = JSON.parse(fs.readFileSync(SENT_FILE, "utf8"));
  fs.writeFileSync(SENT_FILE, JSON.stringify([...sent, { label, outboxId: outbox.id }]));
  console.log(`[push] ${label}: Expo accepted the push`);
}

async function receipts() {
  const sent = JSON.parse(fs.readFileSync(SENT_FILE, "utf8"));
  if (!sent.length) throw new Error("no push was sent");
  const ids = sent.map((s) => s.outboxId);
  // The worker asks Expo only for tickets older than 15 minutes; age these ones instead of
  // waiting. The question to Expo and its answer are real.
  const aged = new Date(Date.now() - 20 * 60_000).toISOString();
  must(
    await admin
      .from("notification_push_tickets")
      .update({ created_at: aged })
      .in("outbox_id", ids)
      .is("checked_at", null),
    "tickets",
  );
  let tickets = [];
  for (const end = Date.now() + RECEIPT_WAIT_MS; Date.now() < end; await sleep(15_000)) {
    await runWorker();
    tickets = must(
      await admin
        .from("notification_push_tickets")
        .select("outbox_id, checked_at, receipt_status, error_code")
        .in("outbox_id", ids),
      "tickets",
    );
    if (tickets.length === sent.length && tickets.every((t) => t.checked_at)) break;
  }
  let failed = false;
  for (const { label, outboxId } of sent) {
    const ticket = tickets.find((t) => t.outbox_id === outboxId);
    const ok = ticket?.receipt_status === "ok";
    if (!ok) failed = true;
    const why = !ticket
      ? "no ticket was stored"
      : !ticket.checked_at
        ? "Expo has no receipt yet"
        : explainPushError(ticket.error_code);
    console.log(`[push] ${label}: receipt ${ok ? "ok" : `not ok (${why})`}`);
  }
  if (failed) throw new Error("not every Expo receipt is ok");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  const commands = { prepare, "wait-token": waitToken, send, receipts };
  try {
    if (!commands[command]) throw new Error(`unknown command "${command ?? ""}"`);
    loadLocalCiEnv();
    admin = createClient(
      process.env.LOCAL_SUPABASE_URL,
      process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY,
      options,
    );
    await commands[command](...args);
  } catch (error) {
    console.error(`[push] Failed: ${error.message}`);
    process.exit(1);
  }
}
