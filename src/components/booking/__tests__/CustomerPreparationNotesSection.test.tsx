import { beforeAll, describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createInstance, type i18n as I18n } from "i18next";
import { CustomerPreparationNotesSection } from "../CustomerPreparationNotesSection";

let i18n: I18n;
beforeAll(async () => {
  i18n = createInstance();
  const ar = (await import("@/lib/i18n/locales/ar")).default;
  const en = (await import("@/lib/i18n/locales/en")).default;
  await i18n.init({ lng: "ar", resources: { ar: { translation: ar }, en: { translation: en } } });
});

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (...args: Parameters<I18n["t"]>) => i18n.t(...args), i18n }),
}));

const rpc = vi.fn();
vi.mock("@/integrations/supabase/client", () => ({
  supabase: { rpc: (...args: unknown[]) => rpc(...args) },
}));

function renderSection(notes: string | null | undefined, providerServiceId?: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <CustomerPreparationNotesSection notes={notes} providerServiceId={providerServiceId} />
    </QueryClientProvider>,
  );
}

describe("CustomerPreparationNotesSection", () => {
  it("renders nothing when notes are empty", () => {
    renderSection("   ");
    expect(screen.queryByText(i18n.t("customerPreparation.sectionTitle"))).toBeNull();
  });

  it("shows the section when notes are set", () => {
    renderSection("كتب الرياضيات\nقلم وورقة");
    expect(screen.getByText(/كتب الرياضيات/)).toBeTruthy();
    expect(screen.getByText(i18n.t("customerPreparation.sectionTitle"))).toBeTruthy();
  });

  it("shows the auto-translation to an English reader, with the original one tap away", async () => {
    await i18n.changeLanguage("en");
    rpc.mockResolvedValue({
      data: [
        {
          entity_id: "ps-1",
          field: "preparation_notes",
          translated_text: "Math books",
          source_lang: "ar",
        },
      ],
      error: null,
    });
    renderSection("كتب الرياضيات", "ps-1");
    expect(await screen.findByText("Math books")).toBeTruthy();
    expect(rpc).toHaveBeenCalledWith("get_text_translations", {
      p_entity_type: "provider_service",
      p_entity_ids: ["ps-1"],
      p_lang: "en",
    });
    expect(screen.getByText(i18n.t("autoTranslate.label"))).toBeTruthy();
    fireEvent.click(screen.getByText(i18n.t("autoTranslate.showOriginal")));
    expect(screen.getByText("كتب الرياضيات")).toBeTruthy();
    await i18n.changeLanguage("ar");
  });
});
