import { afterEach, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ProviderApplyFlow } from "../ProviderApplyFlow";
import type { ApplyDraft } from "@/lib/provider/applyDraft";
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
vi.mock("../ApplyTeachingSetup", () => ({
  applyTeachingServiceRows: (
    services: { id: string; category?: { slug: string } }[],
    selectedIds: string[],
  ) =>
    services.filter(
      (s) => selectedIds.includes(s.id) && s.category?.slug === "quran",
    ),
  ApplyTeachingSetup: () => <div data-testid="apply-teaching-setup" />,
}));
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
  providerId: "provider-test",
  onCapture: vi.fn(),
  onPhoto: vi.fn(),
  loadMissing: vi.fn().mockResolvedValue([]),
};

it("saves step 1, then stays and lists what the server still misses in this step", async () => {
  // The server is the only source of readiness (provider_onboarding_requirements).
  const onSave = vi.fn().mockResolvedValue(undefined);
  const loadMissing = vi.fn().mockResolvedValue(["governorate_required", "service_required"]);
  const draft = { ...empty, mode: "online" as const, name: "A", birthDate: "1990-01-01" };
  render(
    <ProviderApplyFlow {...props} initial={draft} onSave={onSave} loadMissing={loadMissing} />,
  );
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() => expect(screen.getByTestId("apply-missing")).toBeTruthy());
  expect(onSave).toHaveBeenCalledWith(1, expect.objectContaining({ name: "A" }));
  expect(screen.getByText("pro.onboardingWizard.errors.governorate_required")).toBeTruthy();
  // A step 2 item does not stop step 1.
  expect(screen.queryByText("pro.onboardingWizard.errors.service_required")).toBeNull();
  expect(screen.getByText("providerApply.wizard.governorateRequired")).toBeTruthy();
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
    "providerApply.wizard.step1Title",
  );
});

it("moves on when the server misses nothing in this step, whatever the client thinks", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  // An in-person applicant without a governorate: the server does not require one.
  const loadMissing = vi.fn().mockResolvedValue(["service_required"]);
  render(
    <ProviderApplyFlow
      {...props}
      initial={{ ...empty, name: "A", birthDate: "1990-01-01", hasPhoto: true }}
      onSave={onSave}
      loadMissing={loadMissing}
    />,
  );
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() =>
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(
      "providerApply.wizard.step2Title",
    ),
  );
  expect(loadMissing).toHaveBeenCalled();
  expect(screen.queryByTestId("apply-missing")).toBeNull();
});

it("hides an item once the applicant fills it in, until the server answers again", async () => {
  const loadMissing = vi.fn().mockResolvedValue(["legal_name_required"]);
  render(
    <ProviderApplyFlow
      {...props}
      initial={empty}
      onSave={vi.fn().mockResolvedValue(undefined)}
      loadMissing={loadMissing}
    />,
  );
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() =>
    expect(screen.getByText("pro.onboardingWizard.errors.legal_name_required")).toBeTruthy(),
  );
  fireEvent.change(screen.getByLabelText("providerApply.wizard.name"), {
    target: { value: "A" },
  });
  expect(screen.queryByText("pro.onboardingWizard.errors.legal_name_required")).toBeNull();
});

it("opens the last step with the server's list of what is still missing", () => {
  render(
    <ProviderApplyFlow
      {...props}
      initial={empty}
      initialStep={3}
      onSave={vi.fn()}
      initialMissing={["national_id_required", "accuracy_confirmation_required"]}
    />,
  );
  expect(screen.getByTestId("apply-missing")).toBeTruthy();
  expect(screen.getByText("pro.onboardingWizard.errors.national_id_required")).toBeTruthy();
  // Field messages wait for an attempt.
  expect(screen.queryByText("proRound2.agreementRequired")).toBeNull();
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

it("«تغيير» brings the three type cards into view and moves focus to them", () => {
  const scroll = vi.fn();
  const original = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (this: Element) {
    scroll(this.id, screen.getAllByRole("radio", { name: /wizard\.type/ }).length);
  };
  try {
    render(<ProviderApplyFlow {...props} initial={empty} initialStep={2} onSave={vi.fn()} />);
    fireEvent.click(screen.getByRole("radio", { name: /typeTeacher/ }));
    expect(scroll).not.toHaveBeenCalled();
    fireEvent.click(screen.getByText("providerApply.wizard.change"));
    // The three cards are already on the page when it scrolls.
    expect(scroll).toHaveBeenCalledWith("apply-work-type", 3);
    expect(document.activeElement?.id).toBe("apply-work-type");
  } finally {
    Element.prototype.scrollIntoView = original;
  }
});

it("shows the price input for a priced service and no defer-teaching note", () => {
  render(<ProviderApplyFlow {...props} initial={empty} initialStep={2} onSave={vi.fn()} />);
  fireEvent.click(screen.getByRole("radio", { name: /typeTeacher/ }));
  fireEvent.click(screen.getByText("onlineNationwide.workModeOnline"));
  expect(screen.queryByTestId("apply-price-later")).toBeNull();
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
  render(
    <ProviderApplyFlow {...props} initial={readyBabysitter} initialStep={3} onSave={onSave} />,
  );
  fireEvent.click(screen.getByText("providerApply.wizard.submit"));
  await waitFor(() => expect(screen.getByTestId("apply-missing")).toBeTruthy());
  expect(screen.getByText("pro.onboardingWizard.errors.babysitting_details_required")).toBeTruthy();
  // The wizard moved to step 2, where the babysitting details are asked.
  expect(screen.getByText("providerApply.wizard.maxChildren")).toBeTruthy();
  expect(screen.queryByText("providerApply.saveError")).toBeNull();
});

it("babysitting without an age group: the step is saved as shown and the server's answer blocks Next", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const loadMissing = vi.fn().mockResolvedValue(["babysitting_details_required"]);
  render(
    <ProviderApplyFlow
      {...props}
      initial={{ ...readyBabysitter, ageGroups: [], maxChildren: 3 }}
      initialStep={2}
      onSave={onSave}
      loadMissing={loadMissing}
    />,
  );
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() =>
    expect(
      screen.getByText("pro.onboardingWizard.errors.babysitting_details_required"),
    ).toBeTruthy(),
  );
  // The emptied age list is saved, so the server judges what is on screen.
  expect(onSave).toHaveBeenCalledWith(
    2,
    expect.objectContaining({ maxChildren: 3, ageGroups: [] }),
  );
  expect(screen.getByText("providerApply.wizard.babysittingRequired")).toBeTruthy();
  // Still on step 2.
  expect(screen.getByText("providerApply.wizard.maxChildren")).toBeTruthy();
});

it("submit saves every step as shown before the server judges the application", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <ProviderApplyFlow {...props} initial={readyBabysitter} initialStep={3} onSave={onSave} />,
  );
  fireEvent.click(screen.getByText("providerApply.wizard.submit"));
  await waitFor(() => expect(onSave).toHaveBeenCalledTimes(3));
  expect(onSave.mock.calls.map((call) => call[0])).toEqual([1, 2, 3]);
});

it("shows every missing item the server lists, also two from the same section", async () => {
  // errors keeps one code per section; the full list comes as completionMissing.
  const refused = Object.assign(new Error("submission_incomplete"), {
    completionErrors: { personal: "profile_photo_required" },
    completionMissing: ["personal_details_incomplete", "profile_photo_required"],
  });
  const onSave = vi.fn().mockRejectedValue(refused);
  render(
    <ProviderApplyFlow {...props} initial={readyBabysitter} initialStep={3} onSave={onSave} />,
  );
  fireEvent.click(screen.getByText("providerApply.wizard.submit"));
  await waitFor(() => expect(screen.getByTestId("apply-missing")).toBeTruthy());
  expect(screen.getByText("pro.onboardingWizard.errors.personal_details_incomplete")).toBeTruthy();
  expect(screen.getByText("pro.onboardingWizard.errors.profile_photo_required")).toBeTruthy();
});

it("elder care: a companion is not offered the home nursing visit, and a picked one is dropped", async () => {
  const elder = (id: string, slug: string) => ({
    id,
    slug,
    name_en: id,
    name_ar: id,
    category: { slug: "elderly-care" },
    provider_pricing_allowed: true,
    minimum_price: 200,
    maximum_price: 800,
  });
  const onSave = vi.fn().mockResolvedValue(undefined);
  render(
    <ProviderApplyFlow
      {...props}
      services={[
        elder("visit", "elderly-companionship"),
        elder("daily", "elderly-daily-assistance"),
      ]}
      initialStep={2}
      companionRange={{ min: 100, max: 200 }}
      initial={{ ...empty, zones: ["z"], services: ["visit", "daily"], careType: "nurse" }}
      onSave={onSave}
    />,
  );
  expect(screen.getByRole("checkbox", { name: "visit" })).toBeTruthy();
  // One care type question, not one per picked service.
  expect(screen.getAllByText("providerApply.wizard.careCompanion")).toHaveLength(1);
  fireEvent.click(screen.getByText("providerApply.wizard.careCompanion"));
  expect(screen.queryByRole("checkbox", { name: "visit" })).toBeNull();
  expect(screen.getByRole("checkbox", { name: "daily" })).toBeTruthy();
  // Nurse again: the visit is offered, but not picked for them.
  fireEvent.click(screen.getByText("providerApply.wizard.careNurse"));
  expect(screen.getByRole("checkbox", { name: "visit" }).getAttribute("aria-checked")).toBe(
    "false",
  );
  fireEvent.click(screen.getByText("providerApply.wizard.careCompanion"));
  fireEvent.click(screen.getByText("providerApply.next"));
  await waitFor(() => expect(onSave).toHaveBeenCalled());
  expect(onSave.mock.calls[0]![1]).toMatchObject({ careType: "companion", services: ["daily"] });
});

it("does not show the famy price note on lesson services in step 2", () => {
  const quranFamyPriced = {
    ...services[1],
    provider_pricing_allowed: false,
  };
  render(
    <ProviderApplyFlow
      {...props}
      services={[quranFamyPriced]}
      initialStep={2}
      onSave={vi.fn()}
      initial={{
        ...empty,
        mode: "online",
        governorate: "cairo",
        name: "T",
        birthDate: "1990-01-01",
        services: ["quran"],
      }}
    />,
  );
  expect(screen.queryByTestId("apply-price-famy")).toBeNull();
});

it("shows the famy price note when famy sets the service price and it is not a lesson", () => {
  const babysittingFamyPriced = {
    ...services[0],
    provider_pricing_allowed: false,
  };
  render(
    <ProviderApplyFlow
      {...props}
      services={[babysittingFamyPriced]}
      initialStep={2}
      onSave={vi.fn()}
      initial={{
        ...empty,
        mode: "in_person",
        governorate: "cairo",
        zones: ["z"],
        name: "T",
        birthDate: "1990-01-01",
        services: ["baby"],
        maxChildren: 2,
        ageGroups: ["toddler"],
      }}
    />,
  );
  expect(screen.getByTestId("apply-price-famy")).toBeTruthy();
  expect(screen.getByText("proHome.famyPriceNote")).toBeTruthy();
});

it("shows the teaching editor when a lesson service is picked on step 2 in the same visit", async () => {
  const onSave = vi.fn().mockResolvedValue(undefined);
  const quranOnly = services.filter((s) => s.id === "quran");
  render(
    <ProviderApplyFlow
      {...props}
      services={quranOnly}
      initialStep={2}
      initial={{ ...empty, mode: "online", governorate: "cairo", name: "T", birthDate: "1990-01-01" }}
      onSave={onSave}
    />,
  );
  fireEvent.click(screen.getByText("providerApply.wizard.typeTeacher"));
  await waitFor(() => expect(screen.getByText("onlineNationwide.workModeOnline")).toBeTruthy());
  fireEvent.click(screen.getByText("onlineNationwide.workModeOnline"));
  await waitFor(() => expect(screen.getByTestId("apply-teaching-setup")).toBeTruthy());
});
