import { redirect, useNavigate, getRouteApi } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Eye, EyeOff, Check } from "lucide-react";
import { PhoneFrame, PrimaryButton, TopBar } from "@/components/famio/ui";
import { otpService } from "@/lib/otp/OtpService";
import { supabase } from "@/integrations/supabase/client";
import { SignupGenderChoice } from "@/components/auth/SignupGenderChoice";
import type { AvatarStyle } from "@/lib/avatar/avatarStyle";


const routeApi = getRouteApi("/auth/set-password");
function clearPasswordFields(
  setPw: (value: string) => void,
  setConfirmPw: (value: string) => void,
  setShow: (value: boolean) => void,
  setShowConfirm: (value: boolean) => void,
) {
  setPw("");
  setConfirmPw("");
  setShow(false);
  setShowConfirm(false);
}

export function AuthSetPasswordRoute() {
  const { setPasswordContext } = routeApi.useRouteContext();
  return <SetPasswordScreen setPasswordContext={setPasswordContext} />;
}

export type SetPasswordContextData = Extract<
  Awaited<ReturnType<typeof otpService.getSetPasswordContext>>,
  { ok: true }
>;

export function SetPasswordScreen({
  setPasswordContext,
  customerSuccessPath,
  providerSuccessPath = "/pro/onboarding",
  loginPath = "/login",
  forgotPath = "/auth/forgot",
}: {
  setPasswordContext: SetPasswordContextData;
  /** When set, customers navigate here after password setup (online web). */
  customerSuccessPath?: string;
  /** Providers continue here after password setup (online web uses `/online`). */
  providerSuccessPath?: string;
  /** Sign-in page when the session is missing (online web uses `/online/login`). */
  loginPath?: string;
  /** Password-reset restarts here (online web uses `/online/forgot-phone`). */
  forgotPath?: string;
}) {
  const [pw, setPw] = useState("");
  const [confirmPw, setConfirmPw] = useState("");
  const [gender, setGender] = useState<AvatarStyle | null>(null);
  const [show, setShow] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submitLock = useRef(false);
  const nav = useNavigate();
  const { t } = useTranslation();
  const [sessionReady, setSessionReady] = useState<boolean | null>(null);

  useEffect(() => {
    let cancelled = false;
    let resolved = false;
    const finish = (hasSession: boolean) => {
      if (cancelled || resolved) return;
      resolved = true;
      if (hasSession) setSessionReady(true);
      else nav({ to: loginPath, replace: true });
    };
    void supabase.auth.getSession().then(({ data }) => {
      if (data.session) finish(true);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, session) => {
      if (session) finish(true);
    });
    const timer = window.setTimeout(() => finish(false), 4000);
    return () => {
      cancelled = true;
      sub.subscription.unsubscribe();
      window.clearTimeout(timer);
    };
  }, [loginPath, nav]);

  if (sessionReady === null) {
    return (
      <PhoneFrame bg="bg-background">
        <p role="status" className="p-8 text-center text-sm font-semibold text-muted-foreground">
          {t("common.loading")}
        </p>
      </PhoneFrame>
    );
  }

  const longEnough = pw.length >= 8;
  const matches = pw.length > 0 && pw === confirmPw;
  // Sign-up asks «النوع» (required); it picks the picture shown without a photo.
  const isSignup = setPasswordContext.purpose === "signup";
  const valid = longEnough && matches && (!isSignup || gender !== null);

  const submit = async () => {
    if (!valid || loading || submitLock.current) return;
    submitLock.current = true;
    setErr(null);
    setLoading(true);

    const { data: sess } = await supabase.auth.getSession();
    if (!sess.session) {
      setLoading(false);
      submitLock.current = false;
      const msg = t("auth.sessionExpired", "Your session expired. Please verify your phone again.");
      setErr(msg);
      toast.error(msg);
      nav({ to: loginPath, replace: true });
      return;
    }

    const res = await otpService.completePasswordSetup(
      pw,
      isSignup ? (gender ?? undefined) : undefined,
    );
    setLoading(false);
    if (!res.ok) {
      submitLock.current = false;
      const msg = res.message;
      if (res.error === "restart_required") {
        clearPasswordFields(setPw, setConfirmPw, setShow, setShowConfirm);
        setErr(null);
        toast.error(t("auth.passwordRestartRequired", res.message));
        nav({
          to: res.nextStep === "reset" ? forgotPath : loginPath,
          replace: true,
        });
        return;
      }
      if (res.error === "sign_in_required" && res.passwordUpdated) {
        clearPasswordFields(setPw, setConfirmPw, setShow, setShowConfirm);
        setErr(null);
        toast.success(t("auth.passwordSavedSignIn", msg));
        nav({ to: loginPath, replace: true });
        return;
      }
      const shown = t("auth.couldNotSetPassword", msg);
      setErr(shown);
      toast.error(shown);
      if (res.error === "authorization_missing") {
        clearPasswordFields(setPw, setConfirmPw, setShow, setShowConfirm);
        nav({ to: loginPath, replace: true });
      }
      return;
    }

    const {
      data: { user },
      error: userError,
    } = await Promise.race([
      supabase.auth.getUser(),
      new Promise<{ data: { user: null }; error: Error }>((resolve) =>
        setTimeout(() => resolve({ data: { user: null }, error: new Error("timeout") }), 15000),
      ),
    ]);
    if (userError || !user) {
      submitLock.current = false;
      const msg = t(
        "auth.passwordSavedSignIn",
        "Password saved. Please sign in with your new password.",
      );
      clearPasswordFields(setPw, setConfirmPw, setShow, setShowConfirm);
      setErr(null);
      toast.success(msg);
      nav({ to: loginPath, replace: true });
      return;
    }

    toast.success(t("auth.passwordSet", "Password saved."));
    const role = res.role ?? setPasswordContext.role;
    if (role === "provider") {
      nav({ to: providerSuccessPath, replace: true });
      return;
    }

    const prof = await Promise.race([
      supabase
        .from("profiles")
        .select("full_name")
        .eq("id", user.id)
        .maybeSingle()
        .then(({ data }) => data),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 10000)),
    ]).catch(() => null);
    if (customerSuccessPath) {
      // href keeps any search (e.g. ?paymob_return=1) on the destination.
      nav({ href: customerSuccessPath, replace: true });
      return;
    }
    nav({ to: prof?.full_name ? "/home" : "/setup", replace: true });
  };

  const Rule = ({ ok, label }: { ok: boolean; label: string }) => (
    <div
      className={`flex items-center gap-2 text-xs ${ok ? "text-emerald-600" : "text-muted-foreground"}`}
    >
      <Check className={`h-3.5 w-3.5 ${ok ? "opacity-100" : "opacity-40"}`} />
      {label}
    </div>
  );

  const title =
    setPasswordContext.purpose === "reset"
      ? t("auth.resetPasswordTitle", "Set a new password")
      : t("auth.setPasswordTitle", "Set a password");

  return (
    <PhoneFrame bg="bg-surface">
      <TopBar />
      <div className="flex-1 px-6 pt-2">
        <h1 className="text-3xl font-extrabold tracking-tight">{title}</h1>
        <p className="mt-2 text-[15px] text-muted-foreground">
          {t("auth.setPasswordBody", "You'll use this to sign in next time.")}{" "}
          <span className="font-semibold text-foreground" dir="ltr">
            {setPasswordContext.maskedPhone}
          </span>
        </p>

        {isSignup && (
          <SignupGenderChoice
            className="mt-8"
            value={gender}
            onChange={setGender}
            disabled={loading}
          />
        )}

        <label className="mt-8 block text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t("auth.password", "Password")}
        </label>
        <div className="mt-2 flex h-16 items-center gap-3 rounded-2xl border border-border bg-surface px-4 focus-within:border-navy">
          <input
            type={show ? "text" : "password"}
            autoComplete="new-password"
            placeholder="••••••••"
            value={pw}
            onChange={(e) => setPw(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base font-semibold outline-none placeholder:text-muted-foreground/60"
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={t("auth.togglePassword", "Toggle password visibility")}
            className="text-muted-foreground"
          >
            {show ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>

        <label className="mt-4 block text-xs font-bold uppercase tracking-wide text-muted-foreground">
          {t("auth.confirmPassword", "Confirm password")}
        </label>
        <div className="mt-2 flex h-16 items-center gap-3 rounded-2xl border border-border bg-surface px-4 focus-within:border-navy">
          <input
            type={showConfirm ? "text" : "password"}
            autoComplete="new-password"
            placeholder="••••••••"
            value={confirmPw}
            onChange={(e) => setConfirmPw(e.target.value)}
            className="min-w-0 flex-1 bg-transparent text-base font-semibold outline-none placeholder:text-muted-foreground/60"
          />
          <button
            type="button"
            onClick={() => setShowConfirm((v) => !v)}
            aria-label={t("auth.toggleConfirmPassword", "Toggle confirm password visibility")}
            className="text-muted-foreground"
          >
            {showConfirm ? <EyeOff className="h-5 w-5" /> : <Eye className="h-5 w-5" />}
          </button>
        </div>

        <div className="mt-4 space-y-1.5">
          <Rule ok={longEnough} label={t("auth.ruleLenStrong", "At least 8 characters")} />
          <Rule ok={matches} label={t("auth.passwordsMatch", "Passwords match")} />
        </div>

        {err && (
          <div className="mt-4 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            {err}
          </div>
        )}
      </div>
      <div className="safe-bottom px-6 pt-4">
        <PrimaryButton onClick={submit} disabled={!valid || loading}>
          {loading ? t("common.saving", "Saving…") : t("common.save")}
        </PrimaryButton>
      </div>
    </PhoneFrame>
  );
}
