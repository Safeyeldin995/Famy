import { View } from "react-native";
import { AuthPhoneField } from "./auth/AuthFields";
import { Text } from "./Text";
import { space } from "./theme";

/**
 * Labelled Egyptian mobile field for forms (same look as `Field`): fixed "+20",
 * left-to-right digits, leading 0 and country codes dropped, shown as
 * "10 1234 5678". `onChangeText` receives the national digits only.
 */
export function PhoneField({
  label,
  value,
  onChangeText,
  hint,
  optional,
  showValidation,
  testID,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  hint?: string;
  optional?: boolean;
  showValidation?: boolean;
  testID?: string;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <Text weight="bold">{label}</Text>
      <AuthPhoneField
        value={value}
        onChangeText={onChangeText}
        accessibilityLabel={label}
        optional={optional}
        showValidation={showValidation}
        testID={testID ?? "phone-field-input"}
      />
      {hint ? (
        <Text size="sm" tone="muted">
          {hint}
        </Text>
      ) : null}
    </View>
  );
}
