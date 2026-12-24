import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createInstance } from "i18next";
import ar from "@/lib/i18n/locales/ar";
import en from "@/lib/i18n/locales/en";
import { memberToday } from "@/lib/familyMemberAge";

const state = vi.hoisted(() => ({
  dateOfBirth: null as string | null,
  save: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translations.t.bind(translations), i18n: translations }),
}));
vi.mock("sonner", () => ({ toast: { error: state.toastError, success: vi.fn() } }));
vi.mock("@/lib/db/queries", () => ({
  useMyProfile: () => ({
    isLoading: false,
    isError: false,
    isSuccess: true,
    data: { date_of_birth: state.dateOfBirth },
  }),
  useUpdateProfileDateOfBirth: () => ({ mutateAsync: state.save, isPending: false }),
}));
vi.mock("@/components/famio/ui", () => ({
  PrimaryButton: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
}));

const translations = createInstance();
await translations.init({
  lng: "en",
  resources: { en: { translation: en }, ar: { translation: ar } },
});

const { OnlineWebCustomerDobGate } = await import("../OnlineWebCustomerDobGate");

const [year, month] = memberToday().split("-").map(Number);
const pad = (n: number) => String(n).padStart(2, "0");
const adult = `${year - 18}-${pad(month)}-01`;
const seventeen = month === 12 ? `${year - 17}-01-15` : `${year - 18}-${pad(month + 1)}-15`;

function renderGate() {
  render(
    <OnlineWebCustomerDobGate>
      <p>lesson form</p>
    </OnlineWebCustomerDobGate>,
  );
}

function answer(date: string) {
  fireEvent.change(screen.getByLabelText(translations.t("onlineWeb.request.dobLabel")), {
    target: { value: date },
  });
  fireEvent.click(
    screen.getByRole("button", { name: translations.t("onlineWeb.request.dobContinue") }),
  );
}

afterEach(async () => {
  cleanup();
  state.dateOfBirth = null;
  state.save.mockReset();
  state.toastError.mockReset();
  await translations.changeLanguage("en");
});

describe("OnlineWebCustomerDobGate", () => {
  it("tells someone under 18 to ask a parent, and does not save the date", () => {
    renderGate();
    answer(seventeen);
    expect(state.toastError).toHaveBeenCalledWith(en.bookFlow.errors.ONLINE_AGE_MINIMUM);
    expect(state.save).not.toHaveBeenCalled();
  });

  it("saves the date of someone who is 18", () => {
    renderGate();
    answer(adult);
    expect(state.save).toHaveBeenCalledWith({ date_of_birth: adult });
    expect(state.toastError).not.toHaveBeenCalled();
  });

  it("shows the same sentence when the database refuses the date", async () => {
    state.save.mockRejectedValue({ message: "ACCOUNT_AGE_MINIMUM: Famy accounts are for…" });
    renderGate();
    answer(adult);
    await waitFor(() =>
      expect(state.toastError).toHaveBeenCalledWith(en.bookFlow.errors.ONLINE_AGE_MINIMUM),
    );
  });

  it("shows the sentence, not the form, to an account that holds a date under 18", async () => {
    state.dateOfBirth = seventeen;
    await translations.changeLanguage("ar");
    renderGate();
    expect(screen.getByText(ar.bookFlow.errors.ONLINE_AGE_MINIMUM)).toBeTruthy();
    expect(screen.queryByText("lesson form")).toBeNull();
  });

  it("opens the form for an adult", () => {
    state.dateOfBirth = "1986-05-01";
    renderGate();
    expect(screen.getByText("lesson form")).toBeTruthy();
  });
});
