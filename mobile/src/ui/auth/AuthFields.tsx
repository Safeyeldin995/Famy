import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, TextInput, View, type TextInputProps } from "react-native";
import { useTranslation } from "react-i18next";
import { Eye, EyeOff } from "lucide-react-native";
import { bodyTextInputProps } from "../a11y";
import { Text } from "../Text";
import { colors, fontSize, radius, space } from "../theme";
import { useInputFont } from "./useInputFont";
import {
  egyptPhoneInputDigits,
  formatEgyptPhoneDisplay,
  isValidEgyptMobile,
} from "@shared/otp/normalizePhone";

export function AuthLabeledField({
  label,
  labelAccessory,
  children,
}: {
  label: string;
  labelAccessory?: ReactNode;
  children: ReactNode;
}) {
  return (
    <View style={{ gap: space.sm }}>
      {labelAccessory ? (
        <View style={styles.labelRow}>
          <Text size="sm" weight="bold" tone="muted">
            {label}
          </Text>
          {labelAccessory}
        </View>
      ) : (
        <Text size="sm" weight="bold" tone="muted">
          {label}
        </Text>
      )}
      {children}
    </View>
  );
}

/**
 * Egyptian mobile field: a fixed "+20" chip and a left-to-right number typed in
 * Western digits. People can type or paste the number the way they know it
 * (01…, +20…, 0020…, Arabic digits): the leading 0 and any country code are
 * dropped and it shows as "10 1234 5678". `onChangeText` always receives the
 * national digits only. The invalid message appears after leaving the field or
 * when `showValidation` is set (e.g. after pressing continue), never while typing.
 */
export function AuthPhoneField({
  value,
  onChangeText,
  placeholder,
  testID = "auth-phone-input",
  showValidation,
  invalidMessage,
  optional,
  onBlur,
  ...rest
}: Omit<TextInputProps, "value" | "onChangeText" | "placeholder"> & {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  testID?: string;
  showValidation?: boolean;
  invalidMessage?: string;
  optional?: boolean;
}) {
  const { t } = useTranslation();
  const inputFont = useInputFont("bold");
  const [touched, setTouched] = useState(false);
  const digits = egyptPhoneInputDigits(value);
  const invalid = digits.length === 0 ? !optional : !isValidEgyptMobile(digits);
  const showError = invalid && ((touched && digits.length > 0) || Boolean(showValidation));
  return (
    <View style={{ gap: space.xs }}>
      <View style={[styles.field, styles.ltr, showError && styles.fieldError]}>
        <View style={styles.prefix}>
          <Text weight="heavy">🇪🇬 +20</Text>
        </View>
        <TextInput
          {...bodyTextInputProps()}
          {...rest}
          testID={testID}
          value={formatEgyptPhoneDisplay(digits)}
          onChangeText={(v) => onChangeText(egyptPhoneInputDigits(v))}
          onBlur={(e) => {
            setTouched(true);
            onBlur?.(e);
          }}
          placeholder={placeholder ?? t("auth.phonePlaceholderExample")}
          placeholderTextColor={colors.muted}
          keyboardType="phone-pad"
          autoComplete="tel"
          textContentType="telephoneNumber"
          style={[styles.input, { fontFamily: inputFont, writingDirection: "ltr", textAlign: "left" }]}
        />
      </View>
      {showError ? (
        <Text size="sm" weight="bold" tone="danger" accessibilityLiveRegion="polite">
          {invalidMessage ?? t("auth.phoneInvalidEgypt")}
        </Text>
      ) : null}
    </View>
  );
}

export function AuthPasswordField({
  value,
  onChangeText,
  showPassword,
  onToggleShow,
  showPasswordLabel,
  hidePasswordLabel,
  ...rest
}: Omit<TextInputProps, "value" | "onChangeText"> & {
  value: string;
  onChangeText: (value: string) => void;
  showPassword: boolean;
  onToggleShow: () => void;
  showPasswordLabel: string;
  hidePasswordLabel: string;
}) {
  const inputFont = useInputFont("bold");
  return (
    <View style={styles.field}>
      <TextInput
        {...bodyTextInputProps()}
        {...rest}
        value={value}
        onChangeText={onChangeText}
        secureTextEntry={!showPassword}
        placeholderTextColor={colors.muted}
        style={[styles.input, { fontFamily: inputFont }]}
      />
      <Pressable
        onPress={onToggleShow}
        accessibilityRole="button"
        accessibilityLabel={showPassword ? hidePasswordLabel : showPasswordLabel}
        // No Android focus highlight (grey square) behind the icon; it stays reachable by screen readers.
        focusable={false}
        style={styles.eye}
      >
        {showPassword ? (
          <EyeOff size={20} color={colors.muted} />
        ) : (
          <Eye size={20} color={colors.muted} />
        )}
      </Pressable>
    </View>
  );
}

export function AuthTextField({
  style,
  weight = "bold",
  ...rest
}: TextInputProps & { weight?: "regular" | "bold" }) {
  const inputFont = useInputFont(weight);
  return (
    <TextInput
      {...bodyTextInputProps()}
      {...rest}
      placeholderTextColor={colors.muted}
      style={[
        styles.borderedInput,
        { fontFamily: inputFont },
        style,
      ]}
    />
  );
}

export function AuthInlineTextInput({
  style,
  weight = "bold",
  ltr,
  ...rest
}: TextInputProps & { weight?: "regular" | "bold"; ltr?: boolean }) {
  const inputFont = useInputFont(weight);
  return (
    <TextInput
      {...bodyTextInputProps()}
      {...rest}
      placeholderTextColor={colors.muted}
      style={[
        styles.input,
        { fontFamily: inputFont },
        ltr && { writingDirection: "ltr" },
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  labelRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  field: {
    minHeight: 48,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
  },
  ltr: { direction: "ltr" },
  fieldError: { borderColor: colors.destructive },
  prefix: {
    minHeight: 40,
    justifyContent: "center",
    paddingHorizontal: space.sm,
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
  },
  input: { flex: 1, minHeight: 44, fontSize: fontSize.lg, color: colors.foreground },
  eye: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "transparent",
  },
  borderedInput: {
    minHeight: 48,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    paddingHorizontal: space.md,
    fontSize: fontSize.lg,
    color: colors.foreground,
  },
});
