import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Eye, EyeOff } from "lucide-react";
import { enabledWebOAuthProviders, signInWithOAuthProvider } from "@/lib/auth/oauth";
import { onlineAuthCallbackUrl } from "@/lib/auth/onlineWebAuth";
import { stashOnlineWebReturnTo } from "@/lib/web/onlineWebReturnTo";

import { GoogleMark } from "@/components/auth/WebOAuthMarks";
import { v5Card } from "@/lib/web/v5Classes";

export function OnlineAuthCard({ children }: { children: ReactNode }) {
  return <div className={`mx-auto max-w-md space-y-6 p-6 sm:p-8 ${v5Card}`}>{children}</div>;
}

export function OnlineAuthDivider({ label }: { label?: string }) {
  return (
    <div className="flex items-center gap-3 text-pro-12 font-semibold text-muted-foreground">
      <span className="h-px flex-1 bg-border" />
      {label ?? null}
      {label ? <span className="h-px flex-1 bg-border" /> : null}
    </div>
  );
}

/**
 * The sign-in and sign-up forms are server-rendered, so a fast visitor (or a
 * password manager) can fill a field before React takes over. React keeps that
 * text on screen but its state starts empty, which left the submit button
 * disabled. On mount, adopt whatever is already in the field.
 */
function useAdoptTypedBeforeHydration(
  ref: RefObject<HTMLInputElement | null>,
  value: string,
  onChange: (value: string) => void,
) {
  useEffect(() => {
    const typed = ref.current?.value ?? "";
    if (typed && typed !== value) onChange(typed);
    // Only once, right after hydration.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

const FIELD_CLASS =
  "flex h-14 items-center rounded-2xl border border-[var(--site-line)] bg-[var(--site-soft)] transition-colors focus-within:border-[var(--site-pink)] focus-within:ring-2 focus-within:ring-[color-mix(in_srgb,var(--site-pink)_15%,transparent)]";

export function OnlineTextField({
  id,
  label,
  value,
  onChange,
  type = "text",
  autoComplete,
  placeholder,
  ltr,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: "text" | "email";
  autoComplete?: string;
  placeholder?: string;
  ltr?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  useAdoptTypedBeforeHydration(inputRef, value, onChange);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-pro-13 font-bold text-muted-foreground">
        {label}
      </label>
      <div className={FIELD_CLASS}>
        <input
          ref={inputRef}
          id={id}
          type={type}
          dir={ltr ? "ltr" : undefined}
          inputMode={type === "email" ? "email" : undefined}
          autoCapitalize={type === "email" ? "none" : undefined}
          spellCheck={type === "email" ? false : undefined}
          autoComplete={autoComplete}
          placeholder={placeholder}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-11 min-w-0 flex-1 bg-transparent px-4 text-start text-[16px] font-semibold text-foreground outline-none placeholder:font-medium placeholder:text-muted-foreground/60"
        />
      </div>
    </div>
  );
}

export function OnlinePasswordField({
  id,
  label,
  value,
  onChange,
  autoComplete,
  hint,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  autoComplete: "current-password" | "new-password";
  hint?: string;
}) {
  const { t } = useTranslation();
  const [show, setShow] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  useAdoptTypedBeforeHydration(inputRef, value, onChange);
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-pro-13 font-bold text-muted-foreground">
        {label}
      </label>
      <div className={`${FIELD_CLASS} gap-2 ps-4 pe-1.5`}>
        <input
          ref={inputRef}
          id={id}
          type={show ? "text" : "password"}
          dir="ltr"
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="min-h-11 min-w-0 flex-1 bg-transparent text-start text-[16px] font-semibold text-foreground outline-none"
        />
        <button
          type="button"
          onClick={() => setShow((v) => !v)}
          aria-label={show ? t("auth.hidePassword") : t("auth.showPassword")}
          className="focus-ring grid h-11 w-11 shrink-0 place-items-center rounded-xl text-muted-foreground"
        >
          {show ? (
            <EyeOff className="h-5 w-5" aria-hidden />
          ) : (
            <Eye className="h-5 w-5" aria-hidden />
          )}
        </button>
      </div>
      {hint ? <p className="text-pro-12 text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

/** "Continue with Google" for students, shown only when Google is enabled for the website. */
export function OnlineGoogleButton({ returnTo }: { returnTo: string }) {
  const { t } = useTranslation();
  const [busy, setBusy] = useState(false);
  if (!enabledWebOAuthProviders().includes("google")) return null;
  return (
    <div className="space-y-4">
      <OnlineAuthDivider label={t("oauth.or")} />
      <button
        type="button"
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          stashOnlineWebReturnTo(returnTo);
          const { error } = await signInWithOAuthProvider(
            "google",
            onlineAuthCallbackUrl(window.location.origin),
          );
          if (error) {
            setBusy(false);
            toast.error(t("oauth.failedBody"));
          }
        }}
        className="focus-ring flex h-12 w-full items-center justify-center gap-3 rounded-2xl border border-border bg-white text-pro-14 font-extrabold text-foreground disabled:opacity-60"
      >
        <GoogleMark />
        {busy ? t("oauth.redirectingGoogle") : t("oauth.continueWithGoogle")}
      </button>
    </div>
  );
}
