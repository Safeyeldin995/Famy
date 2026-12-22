import { useTranslation } from "react-i18next";
import { useHydrated } from "@/lib/useHydrated";
import { AVATAR_STYLES, type AvatarStyle } from "@/lib/avatar/avatarStyle";

/**
 * «النوع» at sign-up (required): male or female. Saved as `profiles.avatar_style`,
 * it picks the illustrated man or woman shown while the account has no photo.
 */
export function SignupGenderChoice({
  value,
  onChange,
  disabled,
  className = "",
}: {
  value: AvatarStyle | null;
  onChange: (value: AvatarStyle) => void;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  // A tap before hydration has no handler yet and would be lost, so wait.
  const hydrated = useHydrated();
  return (
    <div className={className} role="radiogroup" aria-labelledby="signup-gender-label">
      <p
        id="signup-gender-label"
        className="text-xs font-bold uppercase tracking-wide text-muted-foreground"
      >
        {t("signupGender.label")}
      </p>
      <div className="mt-2 grid grid-cols-2 gap-2">
        {AVATAR_STYLES.map((option) => {
          const active = value === option;
          return (
            <button
              key={option}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled || !hydrated}
              data-testid={`signup-gender-${option}`}
              onClick={() => onChange(option)}
              className={`focus-ring min-h-12 rounded-2xl border py-3 text-pro-14 font-bold transition-all disabled:opacity-60 ${
                active
                  ? "border-brand bg-brand/5 text-brand-text"
                  : "border-border bg-surface text-muted-foreground"
              }`}
            >
              {t(`signupGender.${option}`)}
            </button>
          );
        })}
      </div>
    </div>
  );
}
