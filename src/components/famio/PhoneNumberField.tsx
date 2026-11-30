import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  egyptPhoneInputDigits,
  formatEgyptPhoneDisplay,
  isValidEgyptMobile,
} from "@/lib/otp/normalizePhone";

type Props = {
  id: string;
  label: string;
  /** National digits after +20 ("1012345678"). Any other shape is normalized for display. */
  value: string;
  /** Always receives the national digits only: no +20, no leading 0, no spaces. */
  onChange: (value: string) => void;
  placeholder?: string;
  hint?: string;
  disabled?: boolean;
  autoFocus?: boolean;
  onEnter?: () => void;
  /** Show the "invalid number" message even before the field is left (e.g. after a submit attempt). */
  showValidation?: boolean;
  /** Overrides the default invalid-number message. */
  invalidMessage?: string;
  /** Allow an empty value without showing the invalid message (optional fields). */
  optional?: boolean;
};

/**
 * Egyptian mobile input for the website. "+20" is a fixed chip on the left and
 * the number is always typed left to right in Western digits. People can type
 * or paste the number the way they know it (01…, +20…, 0020…, Arabic digits):
 * the leading 0 and any country code are dropped, and the number is shown as
 * "10 1234 5678". The invalid message only appears after leaving the field or
 * a submit attempt, never while typing.
 */
export function PhoneNumberField({
  id,
  label,
  value,
  onChange,
  placeholder,
  hint,
  disabled,
  autoFocus,
  onEnter,
  showValidation,
  invalidMessage,
  optional,
}: Props) {
  const { t } = useTranslation();
  const [touched, setTouched] = useState(false);
  const digits = egyptPhoneInputDigits(value);
  const invalid = digits.length === 0 ? !optional : !isValidEgyptMobile(digits);
  const showError = invalid && ((touched && digits.length > 0) || Boolean(showValidation));
  const errorId = `${id}-error`;
  const hintId = `${id}-hint`;
  return (
    <div className="space-y-2">
      <label htmlFor={id} className="block text-pro-13 font-bold text-muted-foreground">
        {label}
      </label>
      <div
        dir="ltr"
        className={`flex h-14 items-center gap-2 rounded-2xl border bg-surface px-3 transition-colors focus-within:ring-2 ${
          showError
            ? "border-destructive focus-within:border-destructive focus-within:ring-destructive/15"
            : "border-border/80 focus-within:border-brand focus-within:ring-brand/15"
        }`}
      >
        <span className="inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl bg-surface-2 px-2.5 text-pro-14 font-extrabold text-foreground">
          <span aria-hidden="true">🇪🇬</span>
          <span>+20</span>
        </span>
        <input
          id={id}
          type="tel"
          dir="ltr"
          inputMode="tel"
          autoComplete="tel-national"
          autoFocus={autoFocus}
          disabled={disabled}
          aria-invalid={showError || undefined}
          aria-describedby={
            [showError ? errorId : null, hint && !showError ? hintId : null].filter(Boolean).join(" ") || undefined
          }
          placeholder={placeholder ?? t("auth.phonePlaceholderExample")}
          value={formatEgyptPhoneDisplay(digits)}
          onChange={(e) => onChange(egyptPhoneInputDigits(e.target.value))}
          onBlur={() => setTouched(true)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && onEnter) onEnter();
          }}
          className="min-h-11 min-w-0 flex-1 bg-transparent px-1 text-start text-[16px] font-bold tracking-wide text-foreground outline-none placeholder:font-semibold placeholder:text-muted-foreground/50 disabled:opacity-70"
        />
      </div>
      {showError ? (
        <p id={errorId} role="alert" className="text-pro-12 font-semibold text-destructive">
          {invalidMessage ?? t("auth.phoneInvalidEgypt")}
        </p>
      ) : hint ? (
        <p id={hintId} className="text-pro-12 text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}
