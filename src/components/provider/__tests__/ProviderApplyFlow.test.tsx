import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProviderApplyFlow } from "../ProviderApplyFlow";
import { applyReadinessFor, applyStepReady, type ApplyDraft } from "@/lib/provider/applyDraft";
vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) => key,
    i18n: { language: "ar", dir: () => "rtl" },
  }),
}));
vi.mock("@tanstack/react-router", () => ({
  Link: ({ children }: { children: unknown }) => <a href="/">{children as never}</a>,
  useNavigate: () => vi.fn(),
}));
vi.mock("@/lib/provider/useProviderSignOut", () => ({ useProviderSignOut: () => vi.fn() }));
vi.mock("@/components/famio/LanguageToggle", () => ({ LanguageToggle: () => null }));
afterEach(cleanup);

const services = [
  {
    id: "baby",
    name_en: "Babysitting",
    name_ar: "جليسة",
    category: { slug: "babysitting" },
    provider_pricing_allowed: true,
    minimum_price: 100,
    maximum_price: 500,
  },
  {
    id: "quran",
    name_en: "Quran",
    name_ar: "قرآن",
    category: { slug: "quran" },
    online_allowed: true,
    provider_pricing_allowed: true,
    minimum_price: 100,
    maximum_price: 500,
  },
];
const empty: ApplyDraft = {
  name: "",
  mode: "in_person",
  governorate: "",
  zones: [],
  services: [],
  prices: {},
  front: false,
  back: false,
  agreed: false,
  nursingSyndicate: false,
  nursingQualification: false,
  careType: null,
  birthDate: "",
  hasPhoto: false,
  maxChildren: null,
  ageGroups: [],
  gender: "",
};
const props = {
  zones: [{ id: "z", name_en: "Zayed", name_ar: "زايد" }],
  services,
  onCapture: vi.fn(),
  onPhoto: vi.fn(),
};

it("asks for the governorate of every provider, also an online teacher", () => {
  const draft = {
    ...empty,
    mode: "online" as const,
    name: "A",
    birthDate: "1990-01-01",
    hasPhoto: true,
  };
  const items = applyReadinessFor(draft, services);
  expect(items.find((i) => i.id === "governorate")?.ok).toBe(false);
  expect(applyStepReady(1, draft, services)).toBe(false);
  expect(applyStepReady(1, { ...draft, governorate: "cairo" }, services)).toBe(true);
});

it("does not save step 1 while items are missing and lists them", async () => {
  const onSave = vi.fn();
  render(<ProviderApplyFlow {...props} initial={empty} onSave={onSave} />);
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() => expect(screen.getByTestId("apply-missing")).toBeTruthy());
  expect(onSave).not.toHaveBeenCalled();
  expect(screen.getByText("providerApply.readiness.items.birthDate")).toBeTruthy();
});

it("asks for the work mode only for teachers; babysitting is in-home only", () => {
  render(<ProviderApplyFlow {...props} initial={empty} initialStep={2} onSave={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: /typeTeacher/ }));
  expect(screen.getByText("onlineNationwide.workMode")).toBeTruthy();
  // One question at a time: no zones or services before the mode is answered.
  expect(screen.queryByText("قرآن")).toBeNull();
  fireEvent.click(screen.getByText("onlineNationwide.workModeOnline"));
  expect(screen.queryByText("جليسة")).toBeNull();
  expect(screen.getByText("قرآن")).toBeTruthy();
  // The teacher's service was picked for the applicant, so changing the type asks first.
  // The other cards are hidden until the applicant asks to change the type.
  expect(screen.queryByRole("radio", { name: /typeBabysitting/ })).toBeNull();
  fireEvent.click(screen.getByText("providerApply.wizard.change"));
  fireEvent.click(screen.getByRole("radio", { name: /typeBabysitting/ }));
  fireEvent.click(screen.getByText("providerApply.wizard.typeChangeConfirm"));
  expect(screen.queryByText("onlineNationwide.workMode")).toBeNull();
  expect(screen.getByText("providerApply.wizard.zones")).toBeTruthy();
});

it("shows the price input for a priced service and a note for teaching services", () => {
  render(<ProviderApplyFlow {...props} initial={empty} initialStep={2} onSave={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: /typeTeacher/ }));
  // Services show after the work mode is answered.
  expect(screen.queryByTestId("apply-price-later")).toBeNull();
  fireEvent.click(screen.getByText("onlineNationwide.workModeOnline"));
  // The only teaching service is picked for the applicant: no price now, only the note.
  expect(screen.getByTestId("apply-price-later")).toBeTruthy();
});

it("a successful autosave keeps the applicant on the same step", async () => {
  vi.useFakeTimers();
  try {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<ProviderApplyFlow {...props} initial={empty} initialStep={2} onSave={onSave} />);
    fireEvent.click(screen.getByRole("radio", { name: /typeTeacher/ }));
    fireEvent.click(screen.getByText("onlineNationwide.workModeOnline"));
    await vi.advanceTimersByTimeAsync(2000);
    expect(onSave).toHaveBeenCalledWith(2, expect.anything(), { autosave: true });
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "providerApply.wizard.step2Title",
    );
  } finally {
    vi.useRealTimers();
  }
});

const readyBabysitter = {
  ...empty,
  name: "A",
  birthDate: "1990-01-01",
  governorate: "cairo",
  hasPhoto: true,
  zones: ["z"],
  services: ["baby"],
  prices: { baby: 200 },
  front: true,
  back: true,
  agreed: true,
  maxChildren: 2,
  ageGroups: ["toddler"],
};

it("a refused submit shows the server's missing items and opens the step that asks for them", async () => {
  // provider_submit_onboarding refused: useSubmitOnboarding attaches the server list.
  const refused = Object.assign(new Error("submission_incomplete"), {
    completionErrors: { experience: "babysitting_details_required" },
  });
  const onSave = vi.fn().mockRejectedValue(refused);
  render(<ProviderApplyFlow {...props} initial={readyBabysitter} initialStep={3} onSave={onSave} />);
  fireEvent.click(screen.getByText("providerApply.wizard.submit"));
  await waitFor(() => expect(screen.getByTestId("apply-server-missing")).toBeTruthy());
  expect(
    screen.getByText("pro.onboardingWizard.errors.babysitting_details_required"),
  ).toBeTruthy();
  // The wizard moved to step 2, where the babysitting details are asked.
  expect(screen.getByText("providerApply.wizard.maxChildren")).toBeTruthy();
  expect(screen.queryByText("providerApply.saveError")).toBeNull();
});

it("babysitting without an age group blocks Next with a message but still saves the step", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <ProviderApplyFlow
      {...props}
      initial={{ ...readyBabysitter, ageGroups: [], maxChildren: 3 }}
      initialStep={2}
      onSave={onSave}
    />,
  );
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() =>
    expect(screen.getByText("providerApply.wizard.ageGroupRequired")).toBeTruthy(),
  );
  expect(onSave).toHaveBeenCalledWith(
    2,
    expect.objectContaining({ maxChildren: 3, ageGroups: [] }),
    { autosave: true },
  );
  // Still on step 2.
  expect(screen.getByText("providerApply.wizard.maxChildren")).toBeTruthy();
});

it("shows every missing item the server lists, also two from the same section", async () => {
  // errors keeps one code per section; the full list comes as completionMissing.
  const refused = Object.assign(new Error("submission_incomplete"), {
    completionErrors: { personal: "profile_photo_required" },
    completionMissing: ["personal_details_incomplete", "profile_photo_required"],
  });
  const onSave = vi.fn().mockRejectedValue(refused);
  render(<ProviderApplyFlow {...props} initial={readyBabysitter} initialStep={3} onSave={onSave} />);
  fireEvent.click(screen.getByText("providerApply.wizard.submit"));
  await waitFor(() => expect(screen.getByTestId("apply-server-missing")).toBeTruthy());
  expect(screen.getByText("pro.onboardingWizard.errors.personal_details_incomplete")).toBeTruthy();
  expect(screen.getByText("pro.onboardingWizard.errors.profile_photo_required")).toBeTruthy();
});
