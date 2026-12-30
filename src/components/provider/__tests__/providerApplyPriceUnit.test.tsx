import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { PriceStepper } from "@/components/famio/PriceStepper";
import { formatProviderPriceUnit } from "@/lib/pricing/providerPriceUnit";
import ar from "@/lib/i18n/locales/ar";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, values?: Record<string, unknown>) => {
      const path = key.split(".");
      let node: unknown = ar;
      for (const part of path) node = (node as Record<string, unknown>)?.[part];
      const template = String(node ?? key);
      return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
        values?.[name] == null ? "" : String(values[name]),
      );
    },
    i18n: { language: "ar", dir: () => "rtl" },
  }),
}));

afterEach(cleanup);

const overnightElder = {
  slug: "elderly-overnight-assistance",
  pricing_model: "fixed" as const,
  duration_min: 720,
  fixed_start_time: "18:00:00",
};

describe("provider apply price card layout", () => {
  it("fits the longest package unit inside a 390px apply stepper", () => {
    const unitLabel = formatProviderPriceUnit(
      (key, values) => {
        const path = key.split(".");
        let node: unknown = ar;
        for (const part of path) node = (node as Record<string, unknown>)?.[part];
        const template = String(node ?? key);
        return template.replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
          values?.[name] == null ? "" : String(values[name]),
        );
      },
      overnightElder,
    );
    const root = document.createElement("div");
    root.style.width = "390px";
    document.body.appendChild(root);
  try {
      render(
        <div className="apply-service-card on" style={{ width: "100%" }}>
          <PriceStepper
            min={900}
            max={3500}
            value={1200}
            onChange={() => {}}
            unitLabel={unitLabel}
          />
        </div>,
        { container: root },
      );
      expect(unitLabel).toContain("ليلة");
      expect(unitLabel).not.toContain("الحصة");
      const card = root.querySelector(".apply-service-card") as HTMLElement;
      expect(card.scrollWidth).toBeLessThanOrEqual(390);
      expect(screen.getByText(new RegExp("ليلة"))).toBeTruthy();
    } finally {
      root.remove();
    }
  });
});