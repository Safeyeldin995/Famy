import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { ProviderSetupForm } from "../ProviderSetupForm";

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
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children, ...props }: { children: React.ReactNode }) => <a {...props}>{children}</a>,
}));
import { defaultWorkingHours } from "@/lib/provider/setupHelpers";
afterEach(cleanup);

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);
const snapshot = { provider: { max_children_per_booking: 2 }, age_group_capabilities: [] } as never;

it("enables overnight elder hours fix and clears the warning when pressed", () => {
  wrap(
    <ProviderSetupForm
      item="hours"
      snapshot={{}}
      rules={defaultWorkingHours()}
      services={[
        {
          slug: "elderly-overnight-assistance",
          pricing_model: "fixed",
          fixed_start_time: "18:00",
          duration_min: 720,
        },
      ]}
      onSave={vi.fn()}
      onBack={vi.fn()}
    />,
  );
  expect(screen.getByText("providerHoursFix.packageConflict")).toBeTruthy();
  const button = screen.getByRole("button", { name: "providerHoursFix.addNight" });
  expect((button as HTMLButtonElement).disabled).toBe(false);
  fireEvent.click(button);
  expect(screen.queryByText("providerHoursFix.packageConflict")).toBeNull();
});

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
