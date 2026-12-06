const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const ts = require("../../node_modules/typescript");
const root = path.resolve(__dirname, "../..");
function load(file) {
  const text = new TextDecoder("utf-8", { fatal: true }).decode(fs.readFileSync(file));
  assert(!text.includes("\uFFFD"), `Replacement character in ${file}`);
  const mod = { exports: {} };
  new Function(
    "require",
    "exports",
    "module",
    ts.transpileModule(text, {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    }).outputText,
  )(
    (name) =>
      name.startsWith("@shared/")
        ? load(path.join(root, "src/lib", name.slice(8) + ".ts"))
        : name.startsWith("@/lib/")
          ? load(path.join(root, "src/lib", name.slice(6) + ".ts"))
          : name.startsWith(".")
            ? load(path.resolve(path.dirname(file), name + ".ts"))
            : require(name),
    mod.exports,
    mod,
  );
  return mod.exports;
}
const { emptyMember, validMember, memberInput } = load(
  path.join(root, "mobile/src/lib/familyForm.ts"),
);
const value = { ...emptyMember(), full_name: "Local fixture", date_of_birth: "2020-02-29" };
assert(validMember(value, false, "2026-10-20"));
assert(!validMember({ ...value, date_of_birth: "2021-02-29" }, false, "2026-10-20"));
assert(!validMember({ ...value, date_of_birth: "2027-01-01" }, false, "2026-10-20"));
assert(!validMember({ ...value, full_name: " " }, false, "2026-10-20"));
assert(
  !validMember({ ...value, relationship: "other", relationship_other: "" }, false, "2026-10-20"),
);
assert(!validMember({ ...value, phone: "123" }, false, "2026-10-20"));
assert(!validMember({ ...value, emergency_contact_name: "Local fixture" }, false, "2026-10-20"));
assert(!validMember({ ...value, allergies: "Local fixture" }, false, "2026-10-20"));
assert(!validMember({ ...value, medications: "Local fixture" }, false, "2026-10-20"));
assert(validMember({ ...value, medical_notes: "Local fixture" }, true, "2026-10-20"));
assert(validMember({ ...value, medications: "Local fixture" }, true, "2026-10-20"));
assert.equal(memberInput({ ...value, phone: "01000000000" }, false).phone, "+201000000000");
const { recentProviders, sortProvidersForStudentEducation } = load(
  path.join(root, "mobile/src/lib/presentation.ts"),
);
assert.deepEqual(
  recentProviders([
    { status: "confirmed", provider: { id: "a", services: [] } },
    { status: "completed", provider: { id: "b", services: [] } },
    { status: "completed", provider: { id: "b", services: [] } },
    { status: "completed", provider: null },
  ]).map((p) => p.id),
  ["b"],
);
assert.deepEqual(
  sortProvidersForStudentEducation(
    [{ id: "a" }, { id: "b" }],
    [{ providerId: "b", status: "approved", serviceId: "s", curriculumId: "c", levelId: "l" }],
    { serviceId: "s", curriculumId: "c", levelId: "l" },
  ).map((p) => p.id),
  ["b", "a"],
);
const en = load(path.join(root, "src/lib/i18n/locales/en.ts")).default;
const ar = load(path.join(root, "src/lib/i18n/locales/ar.ts")).default;
assert.deepEqual(Object.keys(en.mobile).sort(), Object.keys(ar.mobile).sort());
assert(/[\u0600-\u06ff]/.test(ar.mobile.bookingPhase2));
assert(!/[\u064b-\u065f\u0670]/.test(JSON.stringify(ar.mobile)));
console.log("PASS: 15 mobile validation, matching, and locale checks.");

const { buildBookingQuote, buildBookingRequest } = load(
  path.join(root, "src/lib/booking/bookingRequest.ts"),
);
const { bookingScreenMissingStep } = load(path.join(root, "src/lib/booking/bookingScreens.ts"));
const { checkoutContinueBlocked, checkoutAddressReady, checkoutAddressOutsideArea } = load(
  path.join(root, "src/lib/booking/checkoutGates.ts"),
);
const { bookingSubmissionFingerprint, resolveIdempotencyKey } = load(
  path.join(root, "src/lib/booking/idempotency.ts"),
);
const { filterFixedStartSlots, cairoWallTime } = load(
  path.join(root, "src/lib/pricing/servicePackages.ts"),
);
const base = {
  service: { pricing_model: "hourly" },
  rate: 100,
  hours: 4,
  capability: null,
  fee: 25,
  vatPercent: 14,
  requirements: [{ id: "r", fulfillment_mode: "either", provider_extra_fee: 20 }],
  requirementChoices: { r: "provider" },
  travelFee: 10,
  promoDiscount: 30,
};
assert.equal(buildBookingQuote(base).total, 481);
assert.equal(
  buildBookingQuote({ ...base, service: { pricing_model: "fixed", duration_min: 480 }, rate: 800 })
    .subtotal,
  800,
);
assert.equal(
  buildBookingQuote({ ...base, capability: { durationMin: 90, price: 300 } }).subtotal,
  300,
);
assert.equal(buildBookingQuote({ ...base, promoDiscount: 9999 }).total, 0);
const gate = {
  service: true,
  tutoring: false,
  capability: false,
  slot: true,
  address: true,
  recipient: true,
  requirements: true,
  payment: true,
};
assert.equal(bookingScreenMissingStep("review", { ...gate, requirements: false }), "requirements");
assert.equal(
  bookingScreenMissingStep("service", { ...gate, tutoring: true, capability: false }),
  "duration",
);
assert.equal(bookingScreenMissingStep("review", { ...gate, address: false }), "address");
assert.equal(bookingScreenMissingStep("review", { ...gate, payment: false }), "payment");
const coveredBookable = {
  isError: false,
  isFetching: false,
  isLoading: false,
  isSuccess: true,
  data: new Map([["svc-1", null]]),
};
const uncoveredBookable = {
  isError: false,
  isFetching: false,
  isLoading: false,
  isSuccess: true,
  data: new Map(),
};
const refetchingBookable = {
  isError: false,
  isFetching: true,
  isLoading: true,
  isSuccess: false,
  data: undefined,
};
const checkoutBase = {
  servicesError: false,
  billingError: false,
  quoteTotal: 481,
  hasService: true,
  needsRate: false,
  packageRate: { isError: false, isFetching: false, isLoading: false, data: 250 },
  capsError: false,
  addressId: "addr-b",
  serviceId: "svc-1",
};
const checkoutSettings = {
  isError: false,
  isFetching: false,
  isLoading: false,
  data: { max_advance_days: 12 },
};
assert.equal(
  checkoutContinueBlocked({
    ...checkoutBase,
    bookable: uncoveredBookable,
    settings: { ...checkoutSettings, data: null },
  }),
  true,
);
assert.equal(
  checkoutContinueBlocked({
    ...checkoutBase,
    bookable: refetchingBookable,
    settings: { ...checkoutSettings, isFetching: true, isLoading: true, data: undefined },
  }),
  false,
);
assert.equal(
  checkoutContinueBlocked({
    ...checkoutBase,
    bookable: coveredBookable,
    settings: checkoutSettings,
  }),
  false,
);
assert.equal(
  checkoutAddressReady({
    addressId: "addr-b",
    hasPinnedAddress: true,
    bookable: coveredBookable,
    serviceId: "svc-1",
  }),
  true,
);
assert.equal(
  checkoutAddressOutsideArea({
    addressId: "addr-a",
    hasPinnedAddress: true,
    bookable: uncoveredBookable,
    serviceId: "svc-1",
  }),
  true,
);
const request = buildBookingRequest({
  providerId: "p",
  serviceId: "s",
  addressId: "a",
  forWhom: "child",
  start: new Date("2026-11-01T08:00Z"),
  end: new Date("2026-11-01T12:00Z"),
  promoStatus: "applied",
  appliedPromoId: "promo",
  notes: "note",
  eitherRequirements: [{ id: "r" }],
  requirementChoices: { r: "provider" },
  selectedCapability: null,
  supervisionMode: "cameras",
});
assert.equal(request.family_member_id, "child");
assert.equal(request.supervision_mode, "cameras");
assert.equal(request.promo_code_id, "promo");
assert(!("price_total" in request));
const fingerprint = bookingSubmissionFingerprint(request),
  key = resolveIdempotencyKey(null, fingerprint, () => "key");
assert.equal(
  resolveIdempotencyKey(key, fingerprint, () => {
    throw Error("duplicate");
  }),
  key,
);
assert.equal(
  filterFixedStartSlots(
    [
      { start: cairoWallTime(new Date(2026, 10, 1), "08:00") },
      { start: cairoWallTime(new Date(2026, 10, 1), "09:00") },
    ],
    { pricing_model: "fixed", duration_min: 480, fixed_start_time: "08:00" },
  ).length,
  1,
);
const { planPostCreatePayment, isPaymentEligibleBookingStatus } = load(
  path.join(root, "mobile/src/lib/bookingPure.ts"),
);
assert.equal(
  planPostCreatePayment({ id: "b", fetch_degraded: true }, { id: "m", method_type: "online" })
    .action,
  "defer",
);
assert.equal(
  planPostCreatePayment({ id: "b" }, { id: "m", method_type: "cash" }).action,
  "create_now",
);
assert.equal(isPaymentEligibleBookingStatus("cancelled"), false);
assert.deepEqual(Object.keys(en.mobileBooking).sort(), Object.keys(ar.mobileBooking).sort());
assert(!/[\u064b-\u065f\u0670]/.test(JSON.stringify(ar.mobileBooking)));
assert.deepEqual(Object.keys(en.mobileChat).sort(), Object.keys(ar.mobileChat).sort());
assert(!/[\u064b-\u065f\u0670]/.test(JSON.stringify(ar.mobileChat)));
const { conversationUnread } = load(path.join(root, "mobile/src/lib/chatPure.ts"));
assert.equal(
  conversationUnread({ created_at: "2026-01-02T10:00:00Z", sender_id: "other" }, "me", null),
  true,
);
assert.equal(
  conversationUnread({ created_at: "2026-01-02T10:00:00Z", sender_id: "me" }, "me", null),
  false,
);
console.log(
  "PASS: 21 Phase 2A pricing, payload, gate, idempotency, package, recovery, chat and locale assertions.",
);

const { mapNotificationDeepLink } = load(
  path.join(root, "src/lib/push/mapNotificationDeepLink.ts"),
);
assert.deepEqual(mapNotificationDeepLink("/booking/abc", "customer"), {
  pathname: "/booking/[id]",
  params: { id: "abc" },
});
assert.deepEqual(mapNotificationDeepLink("/pro/booking/xyz", "provider"), {
  pathname: "/pro-booking/[id]",
  params: { id: "xyz" },
});
assert.deepEqual(mapNotificationDeepLink("/messages/c1", "customer"), {
  pathname: "/chat/[id]",
  params: { id: "c1" },
});
assert.deepEqual(mapNotificationDeepLink("/messages/c1", "provider"), {
  pathname: "/pro-chat/[id]",
  params: { id: "c1" },
});
assert.deepEqual(mapNotificationDeepLink("/notifications", "customer"), {
  pathname: "/notifications",
});
assert.deepEqual(mapNotificationDeepLink("/messages", "provider"), {
  pathname: "/pro-messages",
});
assert.deepEqual(mapNotificationDeepLink("/pro/onboarding", "provider"), {
  pathname: "/pro-onboarding",
});
assert.deepEqual(mapNotificationDeepLink("/online/lessons/b1/room", "customer"), {
  pathname: "/booking/[id]/session",
  params: { id: "b1" },
});
assert.deepEqual(mapNotificationDeepLink("/wallet", "customer"), { pathname: "/wallet" });
assert.deepEqual(mapNotificationDeepLink("/booking/b1?review=1", "customer"), {
  pathname: "/booking/[id]",
  params: { id: "b1", review: "1" },
});
assert.deepEqual(mapNotificationDeepLink("/pro/setup/hours", "provider"), {
  pathname: "/pro-setup/[item]",
  params: { item: "hours" },
});
assert.deepEqual(mapNotificationDeepLink("/pro/documents", "provider"), {
  pathname: "/pro-documents",
});
assert.deepEqual(mapNotificationDeepLink("/home", "customer"), { pathname: "/home" });
assert.deepEqual(mapNotificationDeepLink("/unknown/path", "provider"), { pathname: "/dashboard" });
assert.deepEqual(mapNotificationDeepLink("/unknown/path", "customer"), { pathname: "/home" });
assert.deepEqual(Object.keys(en.mobilePush).sort(), Object.keys(ar.mobilePush).sort());
assert(!/[\u064b-\u065f\u0670]/.test(JSON.stringify(ar.mobilePush)));
const { mobileOAuthRedirectUrl, parseOAuthProviders, resolvePostOAuthNavigationTarget } = load(
  path.join(root, "src/lib/auth/oauthShared.ts"),
);
assert.deepEqual(parseOAuthProviders("google, apple"), ["google", "apple"]);
assert.equal(mobileOAuthRedirectUrl("famy"), "famy://auth/callback");
assert.equal(
  resolvePostOAuthNavigationTarget({
    profilePhone: null,
    profileFullName: "Sam",
    landingPath: "/home",
  }),
  "/setup",
);
const { shouldShowMobileLaunchPushModal, shouldShowMobileCustomerExplanationPushModal } = load(
  path.join(root, "src/lib/push/mobilePromptPolicy.ts"),
);
assert.equal(shouldShowMobileLaunchPushModal("provider", "undetermined", false), true);
assert.equal(shouldShowMobileLaunchPushModal("customer", "undetermined", false), true);
assert.equal(shouldShowMobileLaunchPushModal("customer", "undetermined", true), false);
assert.equal(shouldShowMobileCustomerExplanationPushModal("undetermined", false), true);
assert.equal(shouldShowMobileCustomerExplanationPushModal("undetermined", true), false);
const { pickCurrentBookingPayment } = load(
  path.join(root, "src/lib/payments/currentBookingPayment.ts"),
);
assert.equal(
  pickCurrentBookingPayment([
    { status: "rejected", created_at: "2026-01-02T10:00:00Z" },
    { status: "captured", payment_method_type: "card", created_at: "2026-01-02T11:00:00Z" },
  ])?.status,
  "captured",
);
console.log(
  "PASS: 8 deep-link mapper, mobilePush locale, OAuth, push policy, and payment picker checks.",
);
const { OTP_LENGTH, applyOtpDigitInput } = load(
  path.join(root, "mobile/src/lib/auth/otpCodeInputLogic.ts"),
);
assert.equal(OTP_LENGTH, 6);
assert.equal(applyOtpDigitInput(["", "", "", "", "", ""], 0, "123456").complete, true);
console.log("PASS: mobile OTP input state machine checks.");

// Guest browsing: the saved "book this provider" intent survives sign-up once, for 2 hours.
{
  const { parseGuestIntent, GUEST_INTENT_TTL_MS } = load(
    path.join(root, "mobile/src/lib/guestIntent.ts"),
  );
  const now = 1_800_000_000_000;
  const fresh = JSON.stringify({ providerId: "p1", serviceId: "s1", savedAt: now - 1000 });
  assert.deepEqual(parseGuestIntent(fresh, now), {
    providerId: "p1",
    serviceId: "s1",
    savedAt: now - 1000,
  });
  assert.equal(
    parseGuestIntent(
      JSON.stringify({ providerId: "p1", savedAt: now - GUEST_INTENT_TTL_MS - 1 }),
      now,
    ),
    null,
  );
  assert.equal(parseGuestIntent(JSON.stringify({ providerId: "", savedAt: now }), now), null);
  assert.equal(parseGuestIntent("{not json", now), null);
  assert.equal(parseGuestIntent(null, now), null);
  assert.equal(
    parseGuestIntent(JSON.stringify({ providerId: "p1", serviceId: "", savedAt: now }), now)
      .serviceId,
    undefined,
  );
}
