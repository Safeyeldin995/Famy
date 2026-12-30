import { useEffect, useRef, useState, type ComponentRef } from "react";
import { StyleSheet, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";
import { OTP_LENGTH, applyOtpBackspace, applyOtpDigitInput } from "@/lib/auth/otpCodeInputLogic";
import { compactTextInputProps } from "./a11y";
import { useInputFont } from "./auth/useInputFont";
import { colors, fontSize, radius, shadow, space } from "./theme";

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
  const cellsRef = useRef(value);
  const lastCompleteRef = useRef("");
  const [focused, setFocused] = useState<number | null>(null);
  const { t } = useTranslation();
  const defaultFont = useInputFont("bold");
  const cellFont = inputFont ?? defaultFont;

  useEffect(() => {
    cellsRef.current = value;
    if (!value.some((digit) => digit.length > 0)) {
      lastCompleteRef.current = "";
    }
  }, [value]);

  const focusAt = (index: number) => {
    refs.current[index]?.focus();
  };

  const emitComplete = (next: string[]) => {
    if (!next.every((digit) => digit.length === 1)) return;
    const code = next.join("");
    if (code === lastCompleteRef.current) return;
    lastCompleteRef.current = code;
    onComplete?.(code);
  };

  const handleInput = (index: number, raw: string) => {
    const result = applyOtpDigitInput(cellsRef.current, index, raw);
    cellsRef.current = result.next;
    onChange(result.next);
    focusAt(result.focusIndex);
    if (result.complete) emitComplete(result.next);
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
          onFocus={() => setFocused(index)}
          onBlur={() => setFocused((current) => (current === index ? null : current))}
          onChangeText={(text) => handleInput(index, text)}
          onKeyPress={({ nativeEvent }) => {
            if (nativeEvent.key === "Backspace") {
              const result = applyOtpBackspace(cellsRef.current, index);
              cellsRef.current = result.next;
              onChange(result.next);
              focusAt(result.focusIndex);
            }
          }}
          style={[
            styles.cell,
            digit ? styles.cellFilled : null,
            focused === index ? styles.cellFocused : null,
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
    height: 62,
    borderWidth: 2,
    borderColor: "transparent",
    borderRadius: radius.iconTile,
    backgroundColor: colors.surface2,
    textAlign: "center",
    fontSize: fontSize.h1,
    color: colors.foreground,
  },
  cellFilled: { backgroundColor: colors.surface, ...shadow.card },
  cellFocused: { backgroundColor: colors.surface, borderColor: colors.brand },
  cellInvalid: { borderColor: colors.destructive },
  cellDisabled: { opacity: 0.6 },
});
