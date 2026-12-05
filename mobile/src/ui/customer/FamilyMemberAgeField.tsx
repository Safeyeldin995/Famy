import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { memberAgeFromDate, memberAgeToDate, memberMaxYears } from "@shared/familyMemberAge";
import { Field } from "../Page";
import { Text } from "../Text";
import { colors, space } from "../theme";

const ARABIC_DIGITS = "٠١٢٣٤٥٦٧٨٩";

/**
 * «السن» in one tap, right in the form: children (son / daughter, 0-17) pick a
 * number, adults type it, under-twos also pick the months. No pop-up picker: the
 * nested sheet could not scroll inside «ضيف ابن» (PO report, Dec 2026). The saved
 * birth date is an estimate (`date_of_birth_is_estimated`).
 */
export function FamilyMemberAgeField({
  value,
  relationship,
  onChange,
}: {
  value: string;
  relationship: string;
  onChange: (value: string) => void;
}) {
  const { t } = useTranslation();
  const age = memberAgeFromDate(value);
  const maxYears = memberMaxYears(relationship);
  const [typed, setTyped] = useState(age ? String(age.years) : "");

  useEffect(() => {
    const next = memberAgeFromDate(value);
    setTyped(next ? String(next.years) : "");
  }, [value]);

  const setYears = (years: number) =>
    onChange(memberAgeToDate({ years, months: years < 2 ? (age?.months ?? 0) : 0 }));

  return (
    <View style={{ gap: space.sm }} testID="member-age-field">
      <Text weight="bold">{t("memberAge.label")}</Text>
      {maxYears <= 17 ? (
        <NumberGrid
          label={t("memberAge.years")}
          count={maxYears + 1}
          selected={age?.years}
          testIDPrefix="member-age"
          onPick={setYears}
        />
      ) : (
        <Field
          label={t("memberAge.years")}
          value={typed}
          keyboardType="number-pad"
          maxLength={2}
          ltr
          testID="member-age-years-input"
          onChangeText={(text) => {
            const digits = text
              .replace(/[٠-٩]/g, (d) => String(ARABIC_DIGITS.indexOf(d)))
              .replace(/\D/g, "")
              .slice(0, 2);
            setTyped(digits);
            if (digits === "") onChange("");
            else if (Number(digits) <= maxYears) setYears(Number(digits));
          }}
        />
      )}
      {age && age.years < 2 ? (
        <NumberGrid
          label={t("memberAge.months")}
          count={12}
          selected={age.months}
          testIDPrefix="member-age-month"
          onPick={(months) => onChange(memberAgeToDate({ years: age.years, months }))}
        />
      ) : null}
    </View>
  );
}

function NumberGrid({
  label,
  count,
  selected,
  testIDPrefix,
  onPick,
}: {
  label: string;
  count: number;
  selected: number | undefined;
  testIDPrefix: string;
  onPick: (n: number) => void;
}) {
  return (
    <View style={{ gap: space.sm }} accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Text size="xs" weight="bold" tone="muted">
        {label}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {Array.from({ length: count }, (_, n) => {
          const on = selected === n;
          return (
            <Pressable
              key={n}
              testID={`${testIDPrefix}-${n}`}
              accessibilityRole="radio"
              accessibilityLabel={`${label} ${n}`}
              accessibilityState={{ checked: on }}
              onPress={() => onPick(n)}
              style={{
                flexBasis: "14%",
                flexGrow: 1,
                minHeight: 44,
                borderRadius: 12,
                borderWidth: 1,
                borderColor: on ? colors.brand : colors.border,
                backgroundColor: on ? colors.brandTint : colors.surface,
                alignItems: "center",
                justifyContent: "center",
              }}
            >
              <Text weight="bold" tone={on ? "brand" : undefined}>
                {n}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}
