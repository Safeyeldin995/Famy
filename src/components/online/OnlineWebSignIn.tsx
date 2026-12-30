import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { GraduationCap, Presentation } from "lucide-react";
import { AccountTermsNote } from "@/components/auth/AccountTermsNote";
import { PrimaryButton } from "@/components/famio/ui";
import { PhoneNumberField } from "@/components/famio/PhoneNumberField";
import { useApp } from "@/lib/store";
import { otpService } from "@/lib/otp/OtpService";
import { egyptMobileE164, egyptPhoneInputDigits } from "@/lib/otp/normalizePhone";
import {
  startPhoneOtpFlow,
  phoneOtpFlowErrorMessage,
  type PhoneOtpFlowError,
} from "@/lib/otp/phoneOtpFlow";
import { interpretSignupSendForLoginPhoneContinue } from "@/lib/auth/loginPhoneContinue";
import {
  emailAuthErrorKey,
  isValidEmail,
  resendOnlineSignupConfirmation,
  signInOnlineWithEmail,
} from "@/lib/auth/onlineWebAuth";
import { ONLINE_WEB_ROUTE_IDS } from "@/lib/web/onlineWebSurface";
import { stashOnlineWebReturnTo } from "@/lib/web/onlineWebReturnTo";
import { useOnlineWebAuthRedirect } from "@/lib/web/useOnlineWebAuthRedirect";
import {
  OnlineAuthCard,
  OnlineAuthDivider,
  OnlineGoogleButton,
  OnlinePasswordField,
  OnlineTextField,
} from "@/components/online/OnlineWebAuthParts";

export type OnlineSignInAudience = "student" | "tutor";
export type OnlineSignInMethod = "phone" | "email";
type Method = OnlineSignInMethod;
type PhoneStep = "phone" | "password";

export function OnlineWebSignIn({
  returnTo,
  audience = "student",
  initialMethod = "phone",
  initialPhone,
  methodHref,
  onMethodChange,
}: {
  returnTo: string;
  audience?: OnlineSignInAudience;
  /** Method shown on first render (from `?method=` so it also works before hydration). */
  initialMethod?: OnlineSignInMethod;
  /** Egyptian mobile to prefill (from `?phone=`, e.g. «سجل الدخول بهذا الرقم»). */
  initialPhone?: string;
  /**
   * When set, each method tab is a real link to this URL. A tap that lands
   * before the page has hydrated (slow phone) then loads the page with that
   * method instead of being lost; after hydration the click is handled here.
   */
  methodHref?: (method: OnlineSignInMethod) => string;
  /** Keeps the URL in sync after a client-side switch. */
  onMethodChange?: (method: OnlineSignInMethod) => void;
}) {
  useOnlineWebAuthRedirect(returnTo);
  const isTutor = audience === "tutor";
  const nav = useNavigate();
  const { setProfile, setAuthed } = useApp();
  const { t, i18n } = useTranslation();

  const [method, setMethod] = useState<Method>(initialMethod);
  const [phoneStep, setPhoneStep] = useState<PhoneStep>("phone");
  const [phone, setPhone] = useState(() => egyptPhoneInputDigits(initialPhone ?? ""));
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [tutorNotRegistered, setTutorNotRegistered] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState(false);

  const e164 = egyptMobileE164(phone);
  const showError = (m: string) => {
    setErrorMsg(m);
    toast.error(m, { duration: 8000 });
  };
  const resetErrors = () => {
    setErrorMsg(null);
    setTutorNotRegistered(false);
    setUnconfirmedEmail(false);
  };

  const signInWithPhonePassword = async () => {
    if (!e164 || password.length < 1) return;
    setLoading(true);
    const res = await otpService.signInWithPassword(e164, password);
    setLoading(false);
    if (!res.ok) {
      showError(t("auth.invalidCredentials"));
      return;
    }
    setProfile({ phone: e164 });
    setAuthed(true);
  };

  const continueWithPhone = async () => {
    if (!e164) return;
    setLoading(true);
    const send = await startPhoneOtpFlow(e164, "signup", "customer", {
      languageCode: i18n.language,
    });
    setLoading(false);
    const interpreted = interpretSignupSendForLoginPhoneContinue(
      send.ok
        ? { ok: true }
        : {
            ok: false,
            error: send.error,
            nextStep: send.nextStep,
            retryAfter: send.retryAfter,
            firebaseAuthCode: send.firebaseAuthCode,
          },
    );
    if (interpreted.kind === "registered") {
      setPhoneStep("password");
      return;
    }
    if (interpreted.kind === "proceed_signup_otp") {
      if (isTutor) {
        // Tutors join through the provider application, never as a new student account.
        setTutorNotRegistered(true);
        setErrorMsg(t("onlineWeb.auth.tutorNotRegistered"));
        return;
      }
      stashOnlineWebReturnTo(returnTo);
      setProfile({ phone: e164 });
      nav({ to: ONLINE_WEB_ROUTE_IDS.otp });
      return;
    }
    if (interpreted.kind === "flow_mismatch_signup") {
      setErrorMsg(t("auth.noAccount"));
      return;
    }
    if (interpreted.kind === "error") {
      setErrorMsg(
        phoneOtpFlowErrorMessage(
          interpreted.error as PhoneOtpFlowError,
          t,
          interpreted.retryAfter,
          interpreted.firebaseAuthCode,
        ),
      );
    }
  };

  const signInWithEmail = async () => {
    if (!isValidEmail(email) || password.length < 1) return;
    setLoading(true);
    const res = await signInOnlineWithEmail(email, password);
    setLoading(false);
    if (!res.ok) {
      if (res.error === "email_not_confirmed") setUnconfirmedEmail(true);
      showError(t(emailAuthErrorKey(res.error)));
      return;
    }
    setAuthed(true);
  };

  const resendConfirmation = async () => {
    setLoading(true);
    const res = await resendOnlineSignupConfirmation(email);
    setLoading(false);
    if (!res.ok) {
      showError(t(emailAuthErrorKey(res.error)));
      return;
    }
    toast.success(t("onlineWeb.auth.confirmationResent"));
  };

  const submit = async () => {
    if (loading) return;
    resetErrors();
    if (method === "email") {
      await signInWithEmail();
      return;
    }
    if (phoneStep === "password") {
      await signInWithPhonePassword();
      return;
    }
    await continueWithPhone();
  };

  const canSubmit =
    !loading &&
    (method === "email"
      ? isValidEmail(email) && password.length > 0
      : !!e164 && (phoneStep === "phone" || password.length > 0));

  const primaryLabel = loading
    ? method === "phone" && phoneStep === "phone"
      ? t("common.sending")
      : t("common.signingIn")
    : method === "phone" && phoneStep === "phone"
      ? t("auth.continue")
      : t("auth.signIn");

  const switchMethod = (next: Method) => {
    setMethod(next);
    setPhoneStep("phone");
    setPassword("");
    resetErrors();
    onMethodChange?.(next);
  };

  return (
    <OnlineAuthCard>
      <div>
        <Link
          to={ONLINE_WEB_ROUTE_IDS.home}
          className="focus-ring text-pro-14 font-bold text-brand-text"
        >
          {t("common.back")}
        </Link>
        <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-brand/10 px-3 py-1 text-pro-12 font-bold text-brand-text">
          {isTutor ? (
            <Presentation className="h-4 w-4" aria-hidden />
          ) : (
            <GraduationCap className="h-4 w-4" aria-hidden />
          )}
          {isTutor ? t("onlineWeb.auth.tutorBadge") : t("onlineWeb.auth.studentBadge")}
        </span>
        <h1 className="mt-3 text-pro-24 font-extrabold text-balance">
          {isTutor ? t("onlineWeb.auth.tutorTitle") : t("onlineWeb.auth.studentTitle")}
        </h1>
        <p className="mt-2 text-pro-14 text-muted-foreground">
          {isTutor ? t("onlineWeb.auth.tutorLead") : t("onlineWeb.auth.studentLead")}
        </p>
      </div>

      {!isTutor ? (
        <div
          role="tablist"
          aria-label={t("onlineWeb.auth.methodLabel")}
          className="grid grid-cols-2 gap-1 rounded-full bg-[var(--site-soft)] p-1"
        >
          {(["phone", "email"] as const).map((m) => {
            const tabClass = `focus-ring flex min-h-11 items-center justify-center text-pro-13 font-bold transition-colors ${
              method === m
                ? "rounded-xl bg-white text-brand-text shadow-sm"
                : "rounded-xl text-[var(--site-text-2)]"
            }`;
            const label =
              m === "phone" ? t("onlineWeb.auth.methodPhone") : t("onlineWeb.auth.methodEmail");
            return methodHref ? (
              <a
                key={m}
                href={methodHref(m)}
                role="tab"
                aria-selected={method === m}
                onClick={(e) => {
                  e.preventDefault();
                  if (method !== m) switchMethod(m);
                }}
                className={tabClass}
              >
                {label}
              </a>
            ) : (
              <button
                key={m}
                type="button"
                role="tab"
                aria-selected={method === m}
                onClick={() => switchMethod(m)}
                className={tabClass}
              >
                {label}
              </button>
            );
          })}
        </div>
      ) : null}

      {errorMsg ? (
        <div
          className="space-y-2 rounded-2xl bg-destructive/10 px-4 py-3"
          role="alert"
          data-testid="auth-phone-send-error"
        >
          <p className="text-pro-13 font-semibold text-destructive">{errorMsg}</p>
          {tutorNotRegistered ? (
            <a
              href="/#download"
              className="focus-ring inline-flex min-h-11 items-center text-pro-13 font-extrabold text-brand-text"
            >
              {t("onlineWeb.auth.becomeTutor")}
            </a>
          ) : null}
          {unconfirmedEmail ? (
            <button
              type="button"
              disabled={loading}
              onClick={() => void resendConfirmation()}
              className="focus-ring inline-flex min-h-11 items-center text-pro-13 font-extrabold text-brand-text"
            >
              {t("onlineWeb.auth.resendConfirmation")}
            </button>
          ) : null}
        </div>
      ) : null}

      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        {method === "phone" ? (
          <>
            <PhoneNumberField
              id="online-login-phone"
              label={t("auth.phoneNumber")}
              value={phone}
              disabled={phoneStep === "password" || loading}
              onChange={(v) => {
                setPhone(v);
                if (errorMsg) resetErrors();
              }}
            />
            {phoneStep === "password" ? (
              <>
                <OnlinePasswordField
                  id="online-login-password"
                  label={t("auth.password")}
                  value={password}
                  onChange={setPassword}
                  autoComplete="current-password"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneStep("phone");
                      setPassword("");
                      resetErrors();
                    }}
                    className="focus-ring min-h-11 text-pro-13 font-bold text-brand-text"
                  >
                    {t("auth.changePhone")}
                  </button>
                  <Link
                    to={ONLINE_WEB_ROUTE_IDS.forgotPhone}
                    search={{ phone: egyptPhoneInputDigits(phone) || undefined }}
                    className="focus-ring inline-flex min-h-11 items-center text-pro-13 font-bold text-brand-text"
                  >
                    {t("auth.forgot")}
                  </Link>
                </div>
              </>
            ) : null}
          </>
        ) : (
          <>
            <OnlineTextField
              id="online-login-email"
              label={t("onlineWeb.auth.email")}
              type="email"
              value={email}
              onChange={setEmail}
              autoComplete="email"
              placeholder={t("onlineWeb.auth.emailHint")}
              ltr
            />
            <OnlinePasswordField
              id="online-login-email-password"
              label={t("auth.password")}
              value={password}
              onChange={setPassword}
              autoComplete="current-password"
            />
            <Link
              to={ONLINE_WEB_ROUTE_IDS.forgotPassword}
              className="focus-ring inline-flex min-h-11 items-center text-pro-13 font-bold text-brand-text"
            >
              {t("auth.forgot")}
            </Link>
          </>
        )}

        <PrimaryButton type="submit" disabled={!canSubmit} className="h-12 w-full">
          {primaryLabel}
        </PrimaryButton>
      </form>

      {!isTutor ? (
        <>
          <OnlineGoogleButton returnTo={returnTo} />
          <AccountTermsNote />
          <p className="text-center text-pro-14 text-muted-foreground">
            {t("onlineWeb.auth.noAccount")}{" "}
            <Link
              to={ONLINE_WEB_ROUTE_IDS.signup}
              search={{ returnTo }}
              className="focus-ring font-extrabold text-brand-text"
            >
              {t("onlineWeb.auth.createAccount")}
            </Link>
          </p>
        </>
      ) : null}

      <OnlineAuthDivider />
      <Link
        to={ONLINE_WEB_ROUTE_IDS.login}
        search={isTutor ? { returnTo } : { returnTo, as: "tutor" }}
        className="focus-ring flex min-h-14 items-center justify-between gap-3 rounded-2xl bg-[var(--site-soft)] px-4 py-3 text-pro-14 font-bold text-[var(--site-ink)]"
      >
        <span>{isTutor ? t("onlineWeb.auth.areYouStudent") : t("onlineWeb.auth.areYouTutor")}</span>
        <span className="text-brand-text">{t("onlineWeb.auth.signInHere")}</span>
      </Link>
    </OnlineAuthCard>
  );
}
