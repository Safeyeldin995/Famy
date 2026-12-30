/**
 * Real OtpCodeInput: six quick keys while the parent still shows empty boxes (stale `value`).
 */
import { createElement, useRef } from "react";
import { create, act } from "react-test-renderer";
import { describe, expect, it, vi } from "vitest";
import { OTP_LENGTH } from "@/lib/auth/otpCodeInputLogic";
import { OtpCodeInput } from "@/ui/OtpCodeInput";
import { TextInput } from "react-native";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/ui/auth/useInputFont", () => ({
  useInputFont: () => "System",
}));

vi.mock("@/ui/a11y", () => ({
  compactTextInputProps: () => ({}),
}));

vi.mock("@/ui/theme", () => ({
  colors: {
    surface2: "#eee",
    surface: "#fff",
    foreground: "#000",
    brand: "#00f",
    destructive: "#f00",
  },
  fontSize: { h1: 24 },
  radius: { iconTile: 8 },
  shadow: { card: {} },
  space: { sm: 8 },
}));

function FrozenValueHarness({
  onChange,
  onComplete,
}: {
  onChange: (next: string[]) => void;
  onComplete?: (code: string) => void;
}) {
  const value = useRef(Array.from({ length: OTP_LENGTH }, () => "")).current;
  return createElement(OtpCodeInput, { value, onChange, onComplete });
}

describe("OtpCodeInput rapid entry (real component)", () => {
  it("calls onComplete once with 237514 when six keys arrive before the parent re-renders", () => {
    const onChange = vi.fn();
    const onComplete = vi.fn();
    let tree!: ReturnType<typeof create>;
    act(() => {
      tree = create(createElement(FrozenValueHarness, { onChange, onComplete }));
    });
    const inputs = tree.root.findAllByType(TextInput as never);

    act(() => {
      "237514".split("").forEach((digit, index) => {
        inputs[index]!.props.onChangeText(digit);
      });
    });

    const last = onChange.mock.calls.at(-1)?.[0] as string[] | undefined;
    expect(last?.join("")).toBe("237514");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("237514");
  });
});