/**
 * Real web OtpCodeInput: six quick keys while the parent still shows empty boxes.
 */
import { createElement, useRef } from "react";
import { fireEvent, render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { OtpCodeInput } from "@/components/auth/OtpCodeInput";
import { OTP_LENGTH } from "@/components/auth/otpCodeInputLogic";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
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

describe("web OtpCodeInput rapid entry (real component)", () => {
  it("calls onComplete once with 237514 when six keys arrive before the parent re-renders", () => {
    const onChange = vi.fn();
    const onComplete = vi.fn();
    const { container } = render(createElement(FrozenValueHarness, { onChange, onComplete }));
    const inputs = container.querySelectorAll<HTMLInputElement>("input[inputmode='numeric']");
    expect(inputs).toHaveLength(OTP_LENGTH);

    "237514".split("").forEach((digit, index) => {
      fireEvent.change(inputs[index]!, { target: { value: digit } });
    });

    const last = onChange.mock.calls.at(-1)?.[0] as string[] | undefined;
    expect(last?.join("")).toBe("237514");
    expect(onComplete).toHaveBeenCalledTimes(1);
    expect(onComplete).toHaveBeenCalledWith("237514");
  });
});