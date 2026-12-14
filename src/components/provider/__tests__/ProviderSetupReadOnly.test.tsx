import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProviderSetupForm } from "../ProviderSetupForm";
import { buildApplyReadiness } from "@/lib/provider/applyReadiness";

Object.defineProperty(window, "matchMedia", {
  writable: true,
  value: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
});
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "en", dir: () => "ltr" },
  }),
}));
vi.mock("@/lib/db/settings-queries", () => ({
  useElderCareAllowCompanions: () => ({ data: true }),
}));
afterEach(cleanup);

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const snapshot = { provider: { max_children_per_booking: 2 }, age_group_capabilities: [] } as never;

it("shows the review banner and disables editing and Save while under review", () => {
  const onSave = vi.fn();
  wrap(
    <ProviderSetupForm
      item="babysitting"
      snapshot={snapshot}
      readOnly
      ageGroups={[{ code: "a", name_ar: "أ", name_en: "A" }]}
      onSave={onSave}
      onBack={vi.fn()}
    />,
  );
  expect(screen.getByText("providerSetup.readOnlyBanner")).toBeTruthy();
  expect((screen.getByText("providerSetup.save") as HTMLButtonElement).disabled).toBe(true);
  expect(screen.getByText("A").closest("button")!.matches(":disabled")).toBe(true);
});

it("maps the server read-only error to a clear message", async () => {
  const onSave = vi.fn().mockRejectedValue({
    message: "Provider application is read-only while under review.",
  });
  wrap(
    <ProviderSetupForm item="elder-care" snapshot={snapshot} onSave={onSave} onBack={vi.fn()} />,
  );
  fireEvent.click(screen.getByText("providerSetup.elderCareTypes.nurse"));
  fireEvent.click(screen.getByText("providerSetup.save"));
  await waitFor(() =>
    expect(screen.getByRole("alert").textContent).toBe("common.rpcErrors.underReview"),
  );
});

it("keeps working hours editable while under review", () => {
  wrap(
    <ProviderSetupForm
      item="hours"
      snapshot={snapshot}
      readOnly
      onSave={vi.fn()}
      onBack={vi.fn()}
    />,
  );
  expect(screen.queryByText("providerSetup.readOnlyBanner")).toBeNull();
});

it("lists every missing apply item with the step that fixes it", () => {
  const items = buildApplyReadiness(
    {
      name: "",
      mode: "in_person",
      governorate: "",
      zones: [],
      services: [],
      prices: {},
      front: false,
      back: true,
      agreed: false,
      nursingSyndicate: false,
      nursingQualification: false,
    },
    [],
  );
  expect(items.filter((i) => !i.ok).map((i) => [i.id, i.step])).toEqual([
    ["name", 1],
    ["area", 1],
    ["governorate", 1],
    ["services", 2],
    ["idFront", 3],
    ["agreement", 3],
  ]);
});
