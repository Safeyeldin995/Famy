#!/usr/bin/env node
/**
 * Local-database helpers for iOS Maestro journeys (loopback stack only).
 * Used for payment webhooks, time passing, and slot conflicts the UI cannot do.
 */
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { loadLocalCiEnv } from "../local-ci/env.mjs";
import { LOCAL_CI_STATE_DIR, LOCAL_CI_USERS, LOCAL_CI_PASSWORD } from "../local-ci/fixtures.mjs";

loadLocalCiEnv();

const db = createClient(process.env.LOCAL_SUPABASE_URL, process.env.LOCAL_SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false },
});

function seedJson() {
  const p = path.resolve(LOCAL_CI_STATE_DIR, "seed.json");
  return JSON.parse(fs.readFileSync(p, "utf8"));
}

function bookingId(label) {
  const id = seedJson().emulator?.bookings?.[label];
  if (!id) throw new Error(`no emulator booking label ${label} in seed.json`);
  return id;
}

async function bookingRow(id) {
  const { data, error } = await db
    .from("bookings")
    .select("id, status, price_total, start_at, end_at, service_mode, customer_id, provider_id")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

async function latestPayment(bookingId_) {
  const { data, error } = await db
    .from("payments")
    .select("id, status, amount, payment_method_type")
    .eq("booking_id", bookingId_)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data;
}

async function simulatePaymobCardCapture(paymentId, amountEgp) {
  const reserve = await db.rpc("paymob_reserve_checkout", { p_payment_id: paymentId, p_channel: "card" });
  if (reserve.error) throw new Error(`paymob_reserve_checkout: ${reserve.error.message}`);
  const orderId = 900_000_000 + Math.floor(Math.random() * 90_000_000);
  const integrationId = 4_000_001;
  const store = await db.rpc("paymob_store_checkout_intention", {
    p_payment_id: paymentId,
    p_intention_id: `local-${orderId}`,
    p_checkout_url: `https://accept.paymob.com/unifiedcheckout/?local=${orderId}`,
    p_order_id: orderId,
    p_integration_id: integrationId,
    p_extra_metadata: { local_ios_maestro: true },
  });
  if (store.error) throw new Error(`paymob_store_checkout_intention: ${store.error.message}`);
  const txId = orderId + 1;
  const hook = await db.rpc("paymob_apply_transaction_webhook", {
    p_paymob_transaction_id: txId,
    p_order_id: orderId,
    p_integration_id: integrationId,
    p_currency: "EGP",
    p_success: true,
    p_pending: false,
    p_amount_cents: Math.round(amountEgp * 100),
    p_provider_ref: String(txId),
    p_metadata: { paymob_transaction_id: txId, paymob_order_id: orderId, paymob_success: true, paymob_pending: false },
  });
  if (hook.error) throw new Error(`paymob_apply_transaction_webhook: ${hook.error.message}`);
}

async function creditWallet(customerId, amount) {
  const { error } = await db.rpc("admin_wallet_adjust", {
    p_customer_id: customerId,
    p_direction: "credit",
    p_amount: amount,
    p_category: "gift",
    p_note: "رصيد تجربة محاكي iOS",
    p_booking_id: null,
    p_idempotency_key: `ios-maestro-${randomUUID()}`,
  });
  if (error) throw new Error(`admin_wallet_adjust: ${error.message}`);
}

async function completeOnlineLesson(bookingId_) {
  const b = await bookingRow(bookingId_);
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const end = new Date(Date.now() - 20 * 60_000);
  const start = new Date(end.getTime() - dur);
  const moved = await db
    .from("bookings")
    .update({ start_at: start.toISOString(), end_at: end.toISOString() })
    .eq("id", bookingId_);
  if (moved.error) throw new Error(`move lesson: ${moved.error.message}`);
  const at = (ms) => new Date(ms).toISOString();
  for (const participant of ["customer", "provider"]) {
    for (const [type, when] of [
      ["participant_joined", start.getTime() + 60_000],
      ["participant_left", end.getTime() - 60_000],
    ]) {
      const { error } = await db.rpc("apply_livekit_session_webhook_event", {
        p_event_id: `ios-maestro-${bookingId_}-${participant}-${type}`,
        p_booking_id: bookingId_,
        p_event_type: type,
        p_participant: participant,
        p_event_at: at(when),
      });
      if (error) throw new Error(`livekit event: ${error.message}`);
    }
  }
  const resolved = await db.rpc("resolve_online_session_bookings");
  if (resolved.error) throw new Error(`resolve_online_session_bookings: ${resolved.error.message}`);
}

async function shiftLessonStart(bookingId_, minutes) {
  const b = await bookingRow(bookingId_);
  const dur = new Date(b.end_at).getTime() - new Date(b.start_at).getTime();
  const start = new Date(Date.now() + minutes * 60_000);
  const { error } = await db
    .from("bookings")
    .update({ start_at: start.toISOString(), end_at: new Date(start.getTime() + dur).toISOString() })
    .eq("id", bookingId_);
  if (error) throw new Error(`shift start: ${error.message}`);
}

/** Reserve the same slot أمل shows on day 3 / 17:00 Cairo (matches emulator-seed labels). */
async function holdQuranSlotConflict() {
  const quranProvider = seedJson().emulator?.providers?.quran;
  if (!quranProvider) throw new Error("emulator quran provider missing");
  const customerId = seedJson().users?.customer?.id ?? LOCAL_CI_USERS.customer.id;
  const { data: svc } = await db.from("services").select("id").eq("slug", "quran-memorization").single();
  if (!svc) throw new Error("quran service missing");
  const cairo = new Date(
    new Date(
      `${new Date().toLocaleDateString("en-CA", { timeZone: "Africa/Cairo" })}T17:00:00`,
    ).getTime() + 3 * 86_400_000,
  );
  const start = new Date(cairo.toLocaleString("en-US", { timeZone: "Africa/Cairo" }));
  const vStart = new Date(
    Date.UTC(start.getFullYear(), start.getMonth(), start.getDate(), 15, 0, 0),
  );
  const { data: cap } = await db
    .from("provider_teaching_capabilities")
    .select("id")
    .eq("provider_id", quranProvider)
    .limit(1)
    .maybeSingle();
  const { data, error } = await db.rpc("create_booking", {
    p_provider_id: quranProvider,
    p_service_id: svc.id,
    p_address_id: null,
    p_start_at: vStart.toISOString(),
    p_end_at: new Date(vStart.getTime() + 60 * 60_000).toISOString(),
    p_idempotency_key: randomUUID(),
    p_family_member_id: null,
    p_customer_note: "ios slot hold",
    p_promo_code: null,
    p_extras_json: "[]",
    p_capability_id: cap?.id ?? null,
    p_subject_code: "quran_memorization",
    p_curriculum_code: "na",
    p_level_code: "skill_beginner",
    p_supervision_mode: null,
    p_service_mode: "online",
  });
  if (error) throw new Error(`hold slot booking: ${error.message}`);
  return data;
}

async function setBookingStatus(bookingId_, status) {
  const { error } = await db.from("bookings").update({ status }).eq("id", bookingId_);
  if (error) throw new Error(`set status: ${error.message}`);
}

async function customerIdForPhone(nationalPhone) {
  const digits = nationalPhone.replace(/\D/g, "").replace(/^20/, "").replace(/^0/, "");
  const { data, error } = await db
    .from("profiles")
    .select("id")
    .or(`phone.eq.+20${digits},phone.eq.0${digits}`)
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error(`no profile for phone ${nationalPhone}`);
  return data.id;
}

const [cmd, ...rest] = process.argv.slice(2);

async function main() {
  switch (cmd) {
    case "booking-id":
      console.log(bookingId(rest[0]));
      return;
    case "latest-booking": {
      const cid = await customerIdForPhone(rest[0]);
      const { data, error } = await db
        .from("bookings")
        .select("id")
        .eq("customer_id", cid)
        .order("created_at", { ascending: false })
        .limit(1)
        .single();
      if (error) throw error;
      console.log(data.id);
      return;
    }
    case "credit-customer":
      await creditWallet(await customerIdForPhone(rest[0]), Number(rest[1]));
      console.log("ok");
      return;
    case "simulate-payment": {
      const id = rest[0];
      const payment = await latestPayment(id);
      if (!payment) throw new Error("no payment row");
      await simulatePaymobCardCapture(payment.id, Number(payment.amount));
      console.log("ok");
      return;
    }
    case "pay-with-wallet": {
      const id = rest[0];
      const payment = await latestPayment(id);
      if (!payment) throw new Error("no payment row");
      const { error } = await db.rpc("customer_apply_wallet_at_checkout", { p_payment_id: payment.id });
      if (error) throw new Error(error.message);
      console.log("ok");
      return;
    }
    case "complete-online-lesson":
      await completeOnlineLesson(rest[0]);
      console.log("ok");
      return;
    case "shift-start":
      await shiftLessonStart(rest[0], Number(rest[1]));
      console.log("ok");
      return;
    case "hold-quran-slot":
      await holdQuranSlotConflict();
      console.log("ok");
      return;
    case "set-status":
      await setBookingStatus(rest[0], rest[1]);
      console.log("ok");
      return;
    case "prepare-online-no-dock":
      await setBookingStatus(bookingId("quran_now"), "on_the_way");
      console.log(bookingId("quran_now"));
      return;
    default:
      throw new Error(
        `usage: maestro-db.mjs <booking-id|credit-customer|simulate-payment|pay-with-wallet|complete-online-lesson|shift-start|hold-quran-slot|set-status|prepare-online-no-dock> ...`,
      );
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});