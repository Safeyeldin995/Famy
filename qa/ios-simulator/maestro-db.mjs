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
import {
  LOCAL_CI_STATE_DIR,
  LOCAL_CI_USERS,
  LOCAL_CI_EMULATOR_USERS,
  LOCAL_CI_PASSWORD,
  aliasEmailForLocalPhone,
} from "../local-ci/fixtures.mjs";
import { totpCode, totpWindowRemainingMs } from "../local-ci/totp.mjs";
import { firstQuranBookableSlotIso } from "./peek-quran-slot.mjs";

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

function nationalPhoneForCustomerId(customerId) {
  const users = seedJson().users ?? {};
  for (const [role, id] of Object.entries(users)) {
    if (id !== customerId) continue;
    const spec = LOCAL_CI_USERS[role];
    if (spec?.phone) return spec.phone;
  }
  const emuUsers = seedJson().emulator?.users ?? {};
  for (const [role, id] of Object.entries(emuUsers)) {
    if (id !== customerId) continue;
    const spec = LOCAL_CI_EMULATOR_USERS[role];
    if (spec?.phone) return spec.phone;
  }
  return null;
}

/** Pay-after-accept: pending payment row is created when the customer starts checkout. */
async function ensureCustomerPayment(bookingId_) {
  const existing = await latestPayment(bookingId_);
  if (existing) return existing;
  const { data: booking, error: bErr } = await db
    .from("bookings")
    .select("price_total, carried_fees_amount, currency, customer_id, status, service_mode")
    .eq("id", bookingId_)
    .single();
  if (bErr) throw new Error(`booking: ${bErr.message}`);
  if (booking.service_mode === "online" && booking.status === "pending") {
    throw new Error("payment blocked: online booking still pending (confirm first)");
  }
  const phone = nationalPhoneForCustomerId(booking.customer_id);
  if (!phone) throw new Error(`no phone for customer ${booking.customer_id}`);
  const { data: pm, error: pmErr } = await db
    .from("payment_methods")
    .select("id")
    .eq("code", "paymob")
    .eq("is_active", true)
    .maybeSingle();
  if (pmErr) throw new Error(`paymob method: ${pmErr.message}`);
  if (!pm?.id) throw new Error("paymob payment method missing");
  const due = Number(booking.price_total) + Number(booking.carried_fees_amount ?? 0);
  const client = await customerAuthenticatedClient(phone);
  const { data: inserted, error } = await client
    .from("payments")
    .insert({
      booking_id: bookingId_,
      customer_id: booking.customer_id,
      payment_method_id: pm.id,
      amount: due,
      currency: booking.currency ?? "EGP",
      status: "pending",
    })
    .select("id, status, amount, payment_method_type")
    .single();
  if (error) throw new Error(`create payment: ${error.message}`);
  return inserted;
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

async function adminAuthenticatedClient() {
  const url = process.env.LOCAL_SUPABASE_URL;
  const anon = process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY;
  if (!anon) throw new Error("LOCAL_SUPABASE_PUBLISHABLE_KEY missing");
  const client = createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { error: signErr } = await client.auth.signInWithPassword({
    email: LOCAL_CI_USERS.admin.email,
    password: LOCAL_CI_PASSWORD,
  });
  if (signErr) throw new Error(`admin sign-in: ${signErr.message}`);
  const { data: factors, error: listErr } = await client.auth.mfa.listFactors();
  if (listErr) throw new Error(`admin mfa list: ${listErr.message}`);
  const factor = factors?.totp?.[0];
  if (!factor?.id) throw new Error("admin TOTP factor missing");
  const secret = seedJson().adminTotpSecret;
  if (!secret) throw new Error("adminTotpSecret missing from seed.json");
  if (totpWindowRemainingMs() < 3_000) {
    await new Promise((r) => setTimeout(r, totpWindowRemainingMs() + 250));
  }
  const { error: verifyErr } = await client.auth.mfa.challengeAndVerify({
    factorId: factor.id,
    code: totpCode(secret),
  });
  if (verifyErr) throw new Error(`admin mfa verify: ${verifyErr.message}`);
  return client;
}

async function creditWallet(customerId, amount) {
  const admin = await adminAuthenticatedClient();
  const { error } = await admin.rpc("admin_wallet_adjust", {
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

async function quranOnlineCreatePayload(startAtIso) {
  const quranProvider = seedJson().emulator?.providers?.quran;
  if (!quranProvider) throw new Error("emulator quran provider missing");
  const { data: svc, error: svcErr } = await db
    .from("services")
    .select("id")
    .eq("slug", "quran-lessons")
    .single();
  if (svcErr) throw new Error(`quran service lookup: ${svcErr.message}`);
  if (!svc) throw new Error("quran service missing (slug quran-lessons)");
  const start = new Date(startAtIso);
  const { data: cap, error: capErr } = await db
    .from("provider_teaching_capabilities")
    .select("id")
    .eq("provider_id", quranProvider)
    .limit(1)
    .maybeSingle();
  if (capErr) throw new Error(`quran capability lookup: ${capErr.message}`);
  return {
    p_provider_id: quranProvider,
    p_service_id: svc.id,
    p_address_id: null,
    p_start_at: start.toISOString(),
    p_end_at: new Date(start.getTime() + 60 * 60_000).toISOString(),
    p_idempotency_key: randomUUID(),
    p_family_member_id: null,
    p_notes: "ios slot hold",
    p_promo_code_id: null,
    p_requirement_selections: [],
    p_teaching_capability_id: cap?.id ?? null,
    p_teaching_subject_code: "quran_memorization",
    p_teaching_curriculum_code: "na",
    p_teaching_level_code: "skill_beginner",
    p_supervision_mode: null,
    p_service_mode: "online",
  };
}

function emailForNationalPhone(nationalPhone) {
  const want = nationalPhoneDigits(nationalPhone);
  for (const spec of Object.values(LOCAL_CI_USERS)) {
    if (spec?.phone && nationalPhoneDigits(spec.phone) === want && spec.email) return spec.email;
  }
  for (const spec of Object.values(LOCAL_CI_EMULATOR_USERS)) {
    if (spec?.phone && nationalPhoneDigits(spec.phone) === want && spec.email) return spec.email;
  }
  return aliasEmailForLocalPhone(nationalPhone);
}

async function customerAuthenticatedClient(nationalPhone) {
  const url = process.env.LOCAL_SUPABASE_URL;
  const anon = process.env.LOCAL_SUPABASE_PUBLISHABLE_KEY;
  if (!anon) throw new Error("LOCAL_SUPABASE_PUBLISHABLE_KEY missing");
  const client = createClient(url, anon, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const email = emailForNationalPhone(nationalPhone);
  const { error: signErr } = await client.auth.signInWithPassword({
    email,
    password: LOCAL_CI_PASSWORD,
  });
  if (signErr) throw new Error(`customer sign-in (${nationalPhone}): ${signErr.message}`);
  return client;
}

async function customerQuranBook(nationalPhone, startAtIso) {
  const client = await customerAuthenticatedClient(nationalPhone);
  const payload = await quranOnlineCreatePayload(startAtIso);
  const { data, error } = await client.rpc("create_booking", payload);
  if (error) throw new Error(`customer quran book: ${error.message}`);
  return data;
}

/** parent2 is seeded without DOB (UI tests); online create_booking requires one. */
async function ensureProfileDateOfBirthForOnline(nationalPhone) {
  const customerId = await customerIdForPhone(nationalPhone);
  const { data, error } = await db.from("profiles").select("date_of_birth").eq("id", customerId).single();
  if (error) throw new Error(`peer profile: ${error.message}`);
  if (data?.date_of_birth) return;
  const fallback = LOCAL_CI_USERS.customer.dateOfBirth ?? "1986-04-10";
  const { error: up } = await db.from("profiles").update({ date_of_birth: fallback }).eq("id", customerId);
  if (up) throw new Error(`peer dob: ${up.message}`);
}

/** Second seeded customer (01000000102) takes the slot through create_booking as authenticated. */
async function holdPeerQuranSlot(startAtIso) {
  const peerPhone = process.env.CI_PEER_CUSTOMER_PHONE ?? LOCAL_CI_USERS.parentNoDob.phone;
  await ensureProfileDateOfBirthForOnline(peerPhone);
  const client = await customerAuthenticatedClient(peerPhone);
  const payload = await quranOnlineCreatePayload(startAtIso);
  const { data, error } = await client.rpc("create_booking", payload);
  if (error) throw new Error(`peer hold slot: ${error.message}`);
  return data;
}

async function walletAvailable(customerId) {
  const { data, error } = await db.rpc("customer_wallet_balance_internal", { p_customer_id: customerId });
  if (error) throw new Error(`customer_wallet_balance_internal: ${error.message}`);
  return Number(data ?? 0);
}

async function setBookingStatus(bookingId_, status) {
  const { error } = await db.from("bookings").update({ status }).eq("id", bookingId_);
  if (error) throw new Error(`set status: ${error.message}`);
}

async function quranProviderPhone() {
  return LOCAL_CI_EMULATOR_USERS.quranTutor?.phone ?? process.env.CI_QURAN_PROVIDER_PHONE ?? "01000000203";
}

async function providerConfirmBooking(bookingId_) {
  const client = await customerAuthenticatedClient(await quranProviderPhone());
  const { error } = await client.from("bookings").update({ status: "confirmed" }).eq("id", bookingId_);
  if (error) throw new Error(`provider confirm: ${error.message}`);
}

async function cancellationReasonId(code) {
  const { data, error } = await db.from("cancellation_reasons").select("id").eq("code", code).single();
  if (error) throw new Error(`cancellation reason ${code}: ${error.message}`);
  if (!data?.id) throw new Error(`cancellation reason ${code} missing`);
  return data.id;
}

async function customerCancelBooking(nationalPhone, bookingId_, reasonCode = "customer_change_of_plans") {
  const client = await customerAuthenticatedClient(nationalPhone);
  const reasonId = await cancellationReasonId(reasonCode);
  const { error } = await client.rpc("cancel_booking", {
    p_booking_id: bookingId_,
    p_reason_id: reasonId,
    p_note: "ios maestro integration",
  });
  if (error) throw new Error(`cancel_booking: ${error.message}`);
}

async function bookingCancellationFee(nationalPhone, bookingId_) {
  const client = await customerAuthenticatedClient(nationalPhone);
  const { data, error } = await client.rpc("booking_cancellation_fee", { p_booking_id: bookingId_ });
  if (error) throw new Error(`booking_cancellation_fee: ${error.message}`);
  return Number(data ?? 0);
}

async function bookingPaymentAmount(bookingId_) {
  const payment = await ensureCustomerPayment(bookingId_);
  return Number(payment.amount);
}

function nationalPhoneDigits(nationalPhone) {
  return String(nationalPhone).replace(/\D/g, "").replace(/^20/, "").replace(/^0/, "");
}

/** Seeded local-ci users store profile phone via set_my_contact_phone, not always profiles.phone. */
function customerIdFromSeed(nationalPhone) {
  const want = nationalPhoneDigits(nationalPhone);
  const users = seedJson().users ?? {};
  for (const [role, spec] of Object.entries(LOCAL_CI_USERS)) {
    if (!spec?.phone) continue;
    if (nationalPhoneDigits(spec.phone) !== want) continue;
    const id = users[role];
    if (id) return id;
  }
  const emuUsers = seedJson().emulator?.users ?? {};
  for (const [role, spec] of Object.entries(LOCAL_CI_EMULATOR_USERS)) {
    if (!spec?.phone) continue;
    if (nationalPhoneDigits(spec.phone) !== want) continue;
    const id = emuUsers[role];
    if (id) return id;
  }
  return null;
}

async function customerIdForPhone(nationalPhone) {
  const fromSeed = customerIdFromSeed(nationalPhone);
  if (fromSeed) return fromSeed;
  const digits = nationalPhoneDigits(nationalPhone);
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
      const payment = await ensureCustomerPayment(id);
      await simulatePaymobCardCapture(payment.id, Number(payment.amount));
      console.log("ok");
      return;
    }
    case "pay-with-wallet": {
      const id = rest[0];
      const booking = await bookingRow(id);
      const payment = await ensureCustomerPayment(id);
      const { error } = await db.rpc("customer_apply_wallet_at_checkout", {
        p_payment_id: payment.id,
        p_customer_id: booking.customer_id,
      });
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
    case "hold-peer-quran-slot": {
      const iso = rest[0] || (await firstQuranBookableSlotIso()).start_at;
      await holdPeerQuranSlot(iso);
      console.log(iso);
      return;
    }
    case "customer-quran-book": {
      const iso = rest[1] || (await firstQuranBookableSlotIso()).start_at;
      await customerQuranBook(rest[0], iso);
      console.log(iso);
      return;
    }
    case "try-customer-quran-book": {
      try {
        await customerQuranBook(rest[0], rest[1]);
        console.log("ok");
      } catch (err) {
        const message = err.message || String(err);
        if (/متاح|available|slot|taken|conflict/i.test(message)) {
          console.log("refused");
          return;
        }
        throw err;
      }
      return;
    }
    case "peek-quran-slot": {
      const slot = await firstQuranBookableSlotIso();
      console.log(JSON.stringify(slot));
      return;
    }
    case "wallet-available": {
      const amount = await walletAvailable(await customerIdForPhone(rest[0]));
      console.log(amount);
      return;
    }
    case "set-status":
      await setBookingStatus(rest[0], rest[1]);
      console.log("ok");
      return;
    case "prepare-online-no-dock":
      await setBookingStatus(bookingId("quran_now"), "on_the_way");
      console.log(bookingId("quran_now"));
      return;
    case "provider-confirm-booking":
      await providerConfirmBooking(rest[0]);
      console.log("ok");
      return;
    case "customer-cancel-booking":
      await customerCancelBooking(rest[0], rest[1]);
      console.log("ok");
      return;
    case "booking-cancellation-fee": {
      const fee = await bookingCancellationFee(rest[0], rest[1]);
      console.log(fee);
      return;
    }
    case "booking-payment-amount": {
      const amount = await bookingPaymentAmount(rest[0]);
      console.log(amount);
      return;
    }
    default:
      throw new Error(
        `usage: maestro-db.mjs <booking-id|latest-booking|credit-customer|simulate-payment|pay-with-wallet|complete-online-lesson|shift-start|hold-peer-quran-slot|customer-quran-book|try-customer-quran-book|provider-confirm-booking|customer-cancel-booking|booking-cancellation-fee|booking-payment-amount|peek-quran-slot|wallet-available|set-status|prepare-online-no-dock> ...`,
      );
  }
}

main().catch((err) => {
  console.error(err.message || err);
  process.exit(1);
});