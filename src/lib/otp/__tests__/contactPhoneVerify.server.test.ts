import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  firebase: false,
  verifyOTP: vi.fn(),
  generateOTP: vi.fn(),
  verifyFirebasePhoneIdToken: vi.fn(),
  rpc: vi.fn(),
  getUserById: vi.fn(),
  findUserIdByPhone: vi.fn(),
  recordOtpSendAttemptIfAllowed: vi.fn(),
}));

vi.mock("@/lib/otp/otpProviderKind.server", () => ({
  isFirebaseOtpProvider: () => state.firebase,
}));
vi.mock("@/lib/otp/OtpCoreService.server", () => ({
  loadOtpCoreService: async () => ({
    verifyOTP: state.verifyOTP,
    generateOTP: state.generateOTP,
  }),
}));
vi.mock("@/lib/otp/firebaseAdmin.server", () => ({
  verifyFirebasePhoneIdToken: state.verifyFirebasePhoneIdToken,
}));
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: {
    rpc: state.rpc,
    auth: { admin: { getUserById: state.getUserById } },
  },
}));
vi.mock("@/lib/otp/otpHandlers.server", () => ({
  findUserIdByPhone: state.findUserIdByPhone,
}));
vi.mock("@/lib/otp/otpSendAttempts.server", () => ({
  recordOtpSendAttemptIfAllowed: state.recordOtpSendAttemptIfAllowed,
  requestClientIpForOtpSend: () => "127.0.0.1",
}));

import {
  CONTACT_PHONE_FIREBASE_MAX_AGE_SEC,
  CONTACT_PHONE_OTP_PURPOSE,
  parseEgyptMobileE164,
  sendContactPhoneOtp,
  verifyContactPhoneOtp,
} from "../contactPhoneVerify.server";

const USER = "11111111-1111-1111-1111-111111111111";

beforeEach(() => {
  vi.clearAllMocks();
  state.firebase = false;
  state.getUserById.mockResolvedValue({ data: { user: { id: USER, phone: "" } }, error: null });
  state.findUserIdByPhone.mockResolvedValue(null);
  state.recordOtpSendAttemptIfAllowed.mockResolvedValue({ ok: true });
  state.generateOTP.mockResolvedValue({ ok: true, retryAfter: 60 });
  state.rpc.mockResolvedValue({ data: "201012345678", error: null });
});

describe("parseEgyptMobileE164", () => {
  it("accepts Egyptian mobiles in local or international form", () => {
    expect(parseEgyptMobileE164("01012345678")).toBe("+201012345678");
    expect(parseEgyptMobileE164("+201512345678")).toBe("+201512345678");
  });
  it("rejects other numbers", () => {
    expect(parseEgyptMobileE164("+14155550100")).toBeNull();
    expect(parseEgyptMobileE164("0101234")).toBeNull();
    expect(parseEgyptMobileE164("+201312345678")).toBeNull();
  });
});

describe("sendContactPhoneOtp", () => {
  it("needs a signed-in user", async () => {
    expect(await sendContactPhoneOtp({ userId: null, phone: "01012345678" })).toEqual({
      ok: false,
      error: "unauthorized",
    });
  });

  it("does not touch accounts that signed up with their phone", async () => {
    state.getUserById.mockResolvedValue({
      data: { user: { id: USER, phone: "201000000000" } },
      error: null,
    });
    const res = await sendContactPhoneOtp({ userId: USER, phone: "01012345678" });
    expect(res).toEqual({ ok: false, error: "already_verified" });
    expect(state.generateOTP).not.toHaveBeenCalled();
  });

  it("refuses a number another account already verified", async () => {
    state.findUserIdByPhone.mockResolvedValue("someone-else");
    const res = await sendContactPhoneOtp({ userId: USER, phone: "01012345678" });
    expect(res).toEqual({ ok: false, error: "phone_taken" });
  });

  it("sends a server code with the contact purpose", async () => {
    const res = await sendContactPhoneOtp({ userId: USER, phone: "01012345678" });
    expect(res).toMatchObject({ ok: true, delivery: "server", phoneE164: "+201012345678" });
    expect(state.generateOTP).toHaveBeenCalledWith(
      expect.objectContaining({ phone: "+201012345678", purpose: CONTACT_PHONE_OTP_PURPOSE }),
    );
  });

  it("lets Firebase deliver the SMS in production", async () => {
    state.firebase = true;
    const res = await sendContactPhoneOtp({ userId: USER, phone: "01012345678" });
    expect(res).toMatchObject({ ok: true, delivery: "firebase" });
    expect(state.generateOTP).not.toHaveBeenCalled();
  });
});

describe("verifyContactPhoneOtp", () => {
  it("never marks a phone verified without a valid code", async () => {
    state.verifyOTP.mockResolvedValue({ ok: false, error: "invalid_code" });
    const res = await verifyContactPhoneOtp({ userId: USER, phone: "01012345678", code: "123456" });
    expect(res).toEqual({ ok: false, error: "invalid_code" });
    expect(state.rpc).not.toHaveBeenCalled();

    const malformed = await verifyContactPhoneOtp({
      userId: USER,
      phone: "01012345678",
      code: "12ab",
    });
    expect(malformed).toEqual({ ok: false, error: "invalid_code" });
    expect(state.verifyOTP).toHaveBeenCalledTimes(1);
    expect(state.rpc).not.toHaveBeenCalled();
  });

  it("marks the phone verified for the signed-in user after a valid server code", async () => {
    state.verifyOTP.mockResolvedValue({ ok: true });
    const res = await verifyContactPhoneOtp({ userId: USER, phone: "01012345678", code: "123456" });
    expect(res).toEqual({ ok: true, phone: "201012345678" });
    expect(state.verifyOTP).toHaveBeenCalledWith({
      phone: "+201012345678",
      purpose: CONTACT_PHONE_OTP_PURPOSE,
      code: "123456",
    });
    expect(state.rpc).toHaveBeenCalledWith("famy_mark_phone_verified", {
      p_user_id: USER,
      p_phone: "+201012345678",
    });
  });

  it("checks a recent Firebase token for the same phone", async () => {
    state.firebase = true;
    expect(await verifyContactPhoneOtp({ userId: USER, phone: "01012345678" })).toEqual({
      ok: false,
      error: "invalid_code",
    });

    state.verifyFirebasePhoneIdToken.mockResolvedValue({ ok: false, error: "phone_mismatch" });
    expect(
      await verifyContactPhoneOtp({ userId: USER, phone: "01012345678", idToken: "tok" }),
    ).toEqual({ ok: false, error: "invalid_code" });
    expect(state.rpc).not.toHaveBeenCalled();

    state.verifyFirebasePhoneIdToken.mockResolvedValue({ ok: true });
    await verifyContactPhoneOtp({ userId: USER, phone: "01012345678", idToken: "tok" });
    const [, phone, opts] = state.verifyFirebasePhoneIdToken.mock.calls.at(-1)!;
    expect(phone).toBe("+201012345678");
    expect(opts.nowSec - opts.minAuthTimeSec).toBe(CONTACT_PHONE_FIREBASE_MAX_AGE_SEC);
    expect(state.rpc).toHaveBeenCalledTimes(1);
  });

  it("maps database refusals to clear errors", async () => {
    state.verifyOTP.mockResolvedValue({ ok: true });
    state.rpc.mockResolvedValue({ data: null, error: { message: "PHONE_TAKEN" } });
    expect(
      await verifyContactPhoneOtp({ userId: USER, phone: "01012345678", code: "123456" }),
    ).toEqual({ ok: false, error: "phone_taken" });
    state.rpc.mockResolvedValue({ data: null, error: { message: "PHONE_ALREADY_VERIFIED" } });
    expect(
      await verifyContactPhoneOtp({ userId: USER, phone: "01012345678", code: "123456" }),
    ).toEqual({ ok: false, error: "already_verified" });
  });
});
