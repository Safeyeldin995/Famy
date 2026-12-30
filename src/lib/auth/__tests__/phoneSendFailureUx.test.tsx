import { describe, expect, it } from "vitest";
import i18n from "@/lib/i18n";
import { interpretLoginSend } from "@/lib/auth/loginPhoneContinue";
import { interpretSignupSendForLoginPhoneContinue } from "@/lib/auth/loginPhoneContinue";
import { phoneOtpFlowErrorMessage } from "@/lib/otp/phoneOtpFlow";

const sendFailure = {
  ok: false as const,
  error: "firebase_send_failed" as const,
  firebaseAuthCode: "auth/error-code:-39",
};

describe("phone OTP send failure UX (integration)", () => {
  it("keeps firebaseAuthCode on the login interpretation", () => {
    expect(interpretLoginSend(sendFailure)).toEqual({
      kind: "error",
      error: "firebase_send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    });
    expect(interpretSignupSendForLoginPhoneContinue(sendFailure)).toEqual({
      kind: "error",
      error: "firebase_send_failed",
      firebaseAuthCode: "auth/error-code:-39",
    });
  });

  it("maps -39 to refused copy for login, forgot, and online handlers", async () => {
    await i18n.changeLanguage("en");
    const msg = phoneOtpFlowErrorMessage(
      "firebase_send_failed",
      i18n.t.bind(i18n),
      undefined,
      "auth/error-code:-39",
    );
    expect(msg).toBe(i18n.t("auth.firebaseSendNumberRefused"));
    await i18n.changeLanguage("ar");
    const ar = phoneOtpFlowErrorMessage(
      "firebase_send_failed",
      i18n.t.bind(i18n),
      undefined,
      "auth/error-code:39",
    );
    expect(ar).toBe(i18n.t("auth.firebaseSendNumberRefused"));
  });
});
