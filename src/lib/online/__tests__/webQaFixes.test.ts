// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { createElement, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import i18next from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { isLessonId } from "@/lib/online/lessonId";
import { formatSlotLabel } from "@/lib/online/onlineSlotLabel";
import { onlineLessonRequestQuote } from "@/lib/online/onlineLessonRequestQuote";
import { resolvePostOAuthNavigationTarget } from "@/lib/auth/oauthShared";

const rpc = vi.fn(async () => ({ data: 0, error: null }));
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...a: unknown[]) => (rpc as any)(...a) },
}));

describe("admin sign-in target", () => {
  it("sends admins to /admin even without a customer phone", () => {
    expect(
      resolvePostOAuthNavigationTarget({
        profilePhone: null,
        profileFullName: "Admin",
        landingPath: "/admin",
      }),
    ).toBe("/admin");
  });
  it("still asks customers for a phone", () => {
    expect(
      resolvePostOAuthNavigationTarget({
        profilePhone: null,
        profileFullName: "Sara",
        landingPath: "/home",
      }),
    ).toBe("/auth/phone");
  });
});

describe("admin count queries wait for the MFA gate", () => {
  const wrap = ({ children }: { children: ReactNode }) =>
    createElement(
      QueryClientProvider,
      { client: new QueryClient({ defaultOptions: { queries: { retry: false } } }) },
      children,
    );
  it("does not call the RPCs while disabled, calls them once enabled", async () => {
    const { useAdminStudentParentFlagCount } = await import("@/lib/db/student-parent-link-queries");
    rpc.mockClear();
    const off = renderHook(() => useAdminStudentParentFlagCount({ enabled: false }), { wrapper: wrap });
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).not.toHaveBeenCalled();
    off.unmount();
    const on = renderHook(() => useAdminStudentParentFlagCount({ enabled: true }), { wrapper: wrap });
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_student_parent_flag_count"));
    on.unmount();
  });
});

describe("Arabic plurals", () => {
  it("uses proper plural forms for upcoming lessons", async () => {
    const i = i18next.createInstance();
    await i.init({
      lng: "ar",
      resources: { ar: { translation: ar as any }, en: { translation: en as any } },
    });
    const t = (n: number) => i.t("onlineWeb.hub.upcomingCount", { count: n });
    expect(t(1)).toBe("لديك حصة واحدة قادمة");
    expect(t(2)).toBe("لديك حصتان قادمتان");
    expect(t(4)).toBe("لديك 4 حصص قادمة");
    expect(t(11)).toBe("لديك 11 حصة قادمة");
  });
});

describe("lesson id and slot label", () => {
  it("rejects non-uuid lesson ids", () => {
    expect(isLessonId("abc")).toBe(false);
    expect(isLessonId(undefined)).toBe(false);
    expect(isLessonId("3f2b8c1e-5a4d-4e6f-9a1b-2c3d4e5f6a7b")).toBe(true);
  });
  it("formats time chips with Western digits in Arabic", () => {
    const label = formatSlotLabel(new Date("2026-12-27T08:00:00Z"), "ar", "Africa/Cairo");
    expect(label).toMatch(/^[0-9:\s  ]+\S+$/);
    expect(label).not.toMatch(/[٠-٩]/);
    expect(label).toContain("10:00");
  });
});

describe("request price breakdown", () => {
  it("shows the fee and VAT that make up the total", () => {
    const q = onlineLessonRequestQuote({ durationMin: 60, price: 250 }, { platform_fee: 30, vat_percent: 14 }, 0);
    expect(q.subtotal).toBe(250);
    expect(q.subtotal + q.fee + q.vat - q.discount).toBe(q.total);
  });
});
