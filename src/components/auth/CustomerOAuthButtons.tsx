import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { enabledWebOAuthProviders, signInWithOAuthProvider, type OAuthProvider } from "@/lib/auth/oauth";
import { showWebOAuthProvider } from "@/lib/auth/webOAuthVisibility";

/** Brand marks for stacked OAuth rows (52px / h-13 in Tailwind). */
function GoogleMark() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}

function AppleMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className ?? "h-5 w-5"} aria-hidden="true">
      <path
        fill="currentColor"
        d="M17.05 20.28c-.98.95-2.05 1.88-3.08 1.88-1.02 0-1.31-.63-2.42-.63-1.11 0-1.45.64-2.43.66-1 .02-1.76-.93-2.74-1.88C4.25 17.2 2.94 12.45 4.7 9.39c.87-1.52 2.43-2.48 4.12-2.51 1.03-.02 2 .69 2.65.69.63 0 1.81-.85 3.06-.73.52.02 1.98.21 2.92 1.58-.08.05-1.74 1.02-1.72 2.98.03 2.36 2.06 3.15 2.09 3.17-.02.06-.32 1.11-1.05 2.18zM12.03 7.25c.57-.69 1.03-1.65.92-2.61-.89.04-1.96.59-2.6 1.33-.53.61-1 1.58-.88 2.51.93.07 1.88-.47 2.56-1.23z"
      />
    </svg>
  );
}

function FacebookMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-5 w-5" aria-hidden="true">
      <path
        fill="#1877F2"
        d="M24 12.07C24 5.41 18.63 0 12 0S0 5.41 0 12.07c0 6.02 4.39 11.01 10.13 11.91v-8.42H7.08v-3.49h3.05V9.41c0-3.02 1.79-4.69 4.53-4.69 1.31 0 2.68.23 2.68.23v2.95h-1.51c-1.49 0-1.95.92-1.95 1.87v2.24h3.32l-.53 3.49h-2.79v8.42C19.61 23.08 24 18.09 24 12.07z"
      />
    </svg>
  );
}

const OUTLINED_BTN =
  "focus-ring tap-scale flex h-[52px] w-full items-center justify-center gap-3 rounded-2xl border border-border bg-white text-pro-14 font-extrabold text-foreground disabled:opacity-60";

type Props = {
  disabled?: boolean;
  /** Preview routes disable navigation. */
  previewMode?: boolean;
};

export function CustomerOAuthButtons({ disabled, previewMode }: Props) {
  const { t } = useTranslation();
  const [oauthLoading, setOauthLoading] = useState<OAuthProvider | null>(null);
  const providers = enabledWebOAuthProviders();
  const visible = (p: OAuthProvider) => showWebOAuthProvider(p, providers);

  const run = async (provider: OAuthProvider) => {
    if (previewMode || disabled || oauthLoading) return;
    setOauthLoading(provider);
    const { error } = await signInWithOAuthProvider(provider);
    if (error) {
      setOauthLoading(null);
      toast.error(t("oauth.failedBody"));
    }
  };

  const anyButton =
    visible("google") || visible("apple") || visible("facebook");
  if (!anyButton) return null;

  return (
    <div className="flex flex-col gap-3">
      {visible("google") ? (
        <button
          type="button"
          data-testid="auth-google"
          disabled={previewMode || disabled || oauthLoading !== null}
          onClick={() => run("google")}
          className={OUTLINED_BTN}
        >
          <GoogleMark />
          {oauthLoading === "google" ? t("oauth.redirectingGoogle") : t("oauth.continueWithGoogle")}
        </button>
      ) : null}
      {visible("facebook") ? (
        <button
          type="button"
          data-testid="auth-facebook"
          disabled={previewMode || disabled || oauthLoading !== null}
          onClick={() => run("facebook")}
          className={OUTLINED_BTN}
        >
          <FacebookMark />
          {oauthLoading === "facebook"
            ? t("oauth.redirectingFacebook")
            : t("oauth.continueWithFacebook")}
        </button>
      ) : null}
      {visible("apple") ? (
        <button
          type="button"
          data-testid="auth-apple"
          disabled={previewMode || disabled || oauthLoading !== null}
          onClick={() => run("apple")}
          className="focus-ring tap-scale flex h-[52px] w-full items-center justify-center gap-3 rounded-2xl bg-black text-pro-14 font-extrabold text-white disabled:opacity-60"
        >
          <AppleMark className="h-5 w-5 text-white" />
          {oauthLoading === "apple" ? t("oauth.redirectingApple") : t("oauth.continueWithApple")}
        </button>
      ) : null}
    </div>
  );
}