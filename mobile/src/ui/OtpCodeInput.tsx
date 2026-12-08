import { useRef, type ComponentRef } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";
import { OTP_LENGTH, applyOtpBackspace, applyOtpDigitInput } from "@/lib/auth/otpCodeInputLogic";
import { compactTextInputProps } from "./a11y";
import { useInputFont } from "./auth/useInputFont";
import { colors, fontSize, radius, space } from "./theme";

type Props = {
  value: string[];
  onChange: (next: string[]) => void;
  onComplete?: (code: string) => void;
  disabled?: boolean;
  invalid?: boolean;
  inputFont?: string;
};

export function OtpCodeInput({ value, onChange, onComplete, disabled, invalid, inputFont }: Props) {
  const refs = useRef<(ComponentRef<typeof TextInput> | null)[]>([]);
  const { t } = useTranslation();
  const defaultFont = useInputFont("bold");
  const cellFont = inputFont ?? defaultFont;

  const focusAt = (index: number) => {
    refs.current[index]?.focus();
  };

  const handleInput = (index: number, raw: string) => {
    const result = applyOtpDigitInput(value, index, raw);
    onChange(result.next);
    focusAt(result.focusIndex);
    if (result.complete) onComplete?.(result.next.join(""));
  };

  return (
    <View style={styles.row} accessibilityRole="none">
      {value.map((digit, index) => (
        <TextInput
          key={index}
          testID={`otp-code-${index}`}
          ref={(el) => {
            refs.current[index] = el;
          }}
          {...compactTextInputProps()}
          value={digit}
          editable={!disabled}
          keyboardType="number-pad"
          maxLength={OTP_LENGTH}
          textContentType="oneTimeCode"
          autoComplete={index === 0 ? "sms-otp" : "off"}
          accessibilityLabel={t("auth.otpDigitLabel", {
            position: index + 1,
            total: OTP_LENGTH,
          })}
          onChangeText={(text) => handleInput(index, text)}
          onKeyPress={({ nativeEvent }) => {
            if (nativeEvent.key === "Backspace") {
              const result = applyOtpBackspace(value, index);
              onChange(result.next);
              focusAt(result.focusIndex);
            }
          }}
          style={[
            styles.cell,
            { fontFamily: cellFont },
            invalid && styles.cellInvalid,
            disabled && styles.cellDisabled,
          ]}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    justifyContent: "center",
    gap: space.sm,
    direction: "ltr",
  },
  cell: {
    flex: 1,
    maxWidth: 52,
    height: 60,
    borderWidth: 1,
    borderColor: colors.border,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    textAlign: "center",
    fontSize: fontSize.h1,
    color: colors.foreground,
  },
  cellInvalid: { borderColor: colors.destructive },
  cellDisabled: { opacity: 0.6 },
});
