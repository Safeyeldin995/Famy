import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { enabledWebOAuthProviders, signInWithOAuthProvider, type OAuthProvider } from "@/lib/auth/oauth";
import { showWebOAuthProvider } from "@/lib/auth/webOAuthVisibility";
import { AppleMark, FacebookMark, GoogleMark } from "@/components/auth/WebOAuthMarks";

const OUTLINED_BTN =
  "focus-ring tap-scale flex h-[54px] w-full items-center justify-center gap-3 rounded-full border border-[var(--site-line)] bg-white text-pro-14 font-extrabold text-foreground disabled:opacity-60";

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
          className="focus-ring tap-scale flex h-[54px] w-full items-center justify-center gap-3 rounded-full bg-black text-pro-14 font-extrabold text-white disabled:opacity-60"
        >
          <AppleMark className="h-5 w-5 text-white" fill="#fff" />
          {oauthLoading === "apple" ? t("oauth.redirectingApple") : t("oauth.continueWithApple")}
        </button>
      ) : null}
    </div>
  );
}