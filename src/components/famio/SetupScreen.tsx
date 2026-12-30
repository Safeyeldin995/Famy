import type { ReactNode } from "react";
import { ArrowLeft, Lock } from "lucide-react";
import { useTranslation } from "react-i18next";
import { StickyCta } from "./StickyCta";
import "./providerApply.css";
export function SetupScreen({
  title,
  hint,
  children,
  onBack,
  onSave,
  disabled,
  busy,
  error,
  saveLabel,
  missing,
  readOnlyNotice,
  hideSticky,
}: {
  title: string;
  hint: string;
  children: ReactNode;
  onBack: () => void;
  onSave: () => void;
  disabled?: boolean;
  busy?: boolean;
  error?: string;
  saveLabel?: string;
  missing?: string;
  /** Shown as a banner; Save is disabled. Used while the application is under review. */
  readOnlyNotice?: string;
  /** Parent supplies the only sticky bar (apply wizard). */
  hideSticky?: boolean;
}) {
  const { t, i18n } = useTranslation();
  return (
    <main className="apply-ui apply-screen apply-setup-screen" dir={i18n.dir()}>
      <header className="apply-header">
        <button type="button" className="apply-back" onClick={onBack} aria-label={t("common.back")}>
          <ArrowLeft size={20} className="rtl-flip" />
        </button>
      </header>
      <div className="apply-content">
        <h1 className="apply-title">{title}</h1>
        <p className="apply-subtitle">{hint}</p>
        {readOnlyNotice && (
          <p role="status" className="apply-readonly">
            <Lock size={18} className="shrink-0" aria-hidden="true" />
            {readOnlyNotice}
          </p>
        )}
        <div className="apply-card">{children}</div>
        {error && (
          <p role="alert" className="apply-error">
            {error}
          </p>
        )}
      </div>
      {!hideSticky ? (
        <StickyCta
          disabled={disabled || busy || !!readOnlyNotice}
          onClick={onSave}
          hint={readOnlyNotice ? undefined : missing}
        >
          {busy ? t("providerApply.saving") : (saveLabel ?? t("providerSetup.save"))}
        </StickyCta>
      ) : null}
    </main>
  );
}
