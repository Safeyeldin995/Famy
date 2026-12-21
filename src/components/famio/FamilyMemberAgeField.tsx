import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { memberAgeFromDate, memberAgeToDate, memberMaxYears } from "@/lib/familyMemberAge";

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

function numberChipClass(selected: boolean) {
  return `min-h-11 rounded-xl border text-pro-14 font-bold transition-all ${
    selected ? "border-brand bg-brand/5 text-brand-text" : "border-border bg-surface text-foreground"
  }`;
}

/**
 * «السن» in one tap, right in the form: children (son / daughter, 0-17) pick a
 * number, adults type it, under-twos also pick the months. There is no pop-up
 * picker any more: the nested sheet trapped scrolling inside «ضيف ابن» and could
 * close it with everything typed (PO report, Dec 2026). The saved birth date is an
 * estimate (`date_of_birth_is_estimated`).
 */
export function FamilyMemberAgeField({
  value,
  relationship,
  onChange,
}: {
  value: string;
  relationship: string;
  onChange: (value: string) => void;
  /** Kept for callers; the field no longer opens a nested sheet. */
  nested?: boolean;
}) {
  const { t } = useTranslation();
  const age = memberAgeFromDate(value);
  const maxYears = memberMaxYears(relationship);
  const childPicker = maxYears <= 17;
  const [typed, setTyped] = useState(age ? String(age.years) : "");

  useEffect(() => {
    // Follow outside changes (e.g. a new relationship cleared the age).
    const next = memberAgeFromDate(value);
    setTyped(next ? String(next.years) : "");
  }, [value]);

  const setYears = (years: number) =>
    onChange(memberAgeToDate({ years, months: years < 2 ? (age?.months ?? 0) : 0 }));

  return (
    <fieldset className="apply-ui" data-testid="member-age-field">
      <legend className="text-pro-12 font-bold text-muted-foreground">
        {t("memberAge.label")}
      </legend>
      {childPicker ? (
        <div
          className="mt-2 grid grid-cols-6 gap-2"
          role="radiogroup"
          aria-label={t("memberAge.years")}
        >
          {Array.from({ length: maxYears + 1 }, (_, n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={age?.years === n}
              data-testid={`member-age-${n}`}
              onClick={() => setYears(n)}
              className={numberChipClass(age?.years === n)}
            >
              {n}
            </button>
          ))}
        </div>
      ) : (
        <label className="mt-2 flex items-center gap-3">
          <input
            inputMode="numeric"
            dir="ltr"
            maxLength={2}
            aria-label={t("memberAge.years")}
            data-testid="member-age-years-input"
            value={typed}
            onChange={(e) => {
              const digits = e.target.value
                .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
                .replace(/\D/g, "")
                .slice(0, 2);
              setTyped(digits);
              if (digits === "") {
                onChange("");
                return;
              }
              const years = Number(digits);
              if (years <= maxYears) setYears(years);
            }}
            className="h-12 w-24 rounded-2xl border border-border bg-surface px-4 text-center text-pro-16 font-bold outline-none focus:border-brand"
          />
          <span className="text-pro-14 font-bold text-muted-foreground">
            {t("memberAge.years")}
          </span>
        </label>
      )}
      {age && age.years < 2 ? (
        <div className="mt-3">
          <p className="text-pro-12 font-bold text-muted-foreground">{t("memberAge.months")}</p>
          <div
            className="mt-2 grid grid-cols-6 gap-2"
            role="radiogroup"
            aria-label={t("memberAge.months")}
          >
            {Array.from({ length: 12 }, (_, n) => (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={age.months === n}
                data-testid={`member-age-month-${n}`}
                onClick={() => onChange(memberAgeToDate({ years: age.years, months: n }))}
                className={numberChipClass(age.months === n)}
              >
                {n}
              </button>
            ))}
          </div>
        </div>
      ) : null}
    </fieldset>
  );
}
