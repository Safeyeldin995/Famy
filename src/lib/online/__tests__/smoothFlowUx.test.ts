import { describe, expect, it } from "vitest";
import {
  ONLINE_WEB_WALLET_FIRST_CHECKOUT,
  onlineCancellationPolicyForWeb,
  onlineCancelPolicySummary,
} from "../smoothFlowUx";

describe("online web smooth flow UX", () => {
  it("uses wallet-first checkout and 4h/50% online cancel defaults", () => {
    expect(ONLINE_WEB_WALLET_FIRST_CHECKOUT).toBe(true);
    expect(onlineCancellationPolicyForWeb()).toEqual({
      fee_mode: "percent",
      fee_value: 50,
      free_cancel_hours: 4,
    });
  });

  // #720: the sentence comes from i18n for every fee mode, so a fixed fee is never shown as free.
  it("picks the policy sentence for percent, fixed and no fee", () => {
    const t = (key: string, values?: Record<string, unknown>) => `${key}|${JSON.stringify(values ?? {})}`;
    const percent = onlineCancelPolicySummary({ fee_mode: "percent", fee_value: 50, free_cancel_hours: 4 }, t);
    expect(percent).toContain("onlineWeb.cancelPolicy.summaryPercent");
    expect(percent).toContain('"percent":50');
    expect(percent).toContain('"hoursBefore":"4 ساعات"');
    const fixed = onlineCancelPolicySummary({ fee_mode: "fixed", fee_value: 50, free_cancel_hours: 2 }, t);
    expect(fixed).toContain("onlineWeb.cancelPolicy.summaryFixed");
    expect(fixed).toContain('"hoursBefore":"ساعتين"');
    expect(fixed).toContain("50");
    expect(onlineCancelPolicySummary({ fee_mode: "fixed", fee_value: 0, free_cancel_hours: 2 }, t)).toContain(
      "onlineWeb.cancelPolicy.summaryFree",
    );
  });
});