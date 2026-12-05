import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const state = vi.hoisted(() => ({
  mutateAsync: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { dir: () => "rtl" } }),
}));
vi.mock("sonner", () => ({ toast: { success: state.toast, error: vi.fn() } }));
vi.mock("@/lib/db/family-members-queries", () => ({
  useCreateFamilyMember: () => ({ mutateAsync: state.mutateAsync, isPending: false }),
}));
vi.mock("@/components/famio/FamilyMemberForm", () => ({
  emptyFamilyMemberFormValue: () => ({ fullName: "" }),
  familyMemberFormValueToInput: (v: unknown) => v,
  FamilyMemberForm: ({
    value,
    onChange,
    onSubmit,
    submitLabel,
    error,
  }: {
    value: { fullName: string };
    onChange: (v: { fullName: string }) => void;
    onSubmit: () => void;
    submitLabel: string;
    error?: string;
  }) => (
    <>
      <input
        aria-label="name"
        value={value.fullName}
        onChange={(e) => onChange({ fullName: e.target.value })}
      />
      {error ? <p role="alert">{error}</p> : null}
      <button type="button" onClick={onSubmit}>
        {submitLabel}
      </button>
    </>
  ),
}));

import { AddChildSheet } from "../AddChildSheet";
import { FORM_DRAFT_KEYS, clearFormDraft } from "@/lib/formDraft";

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  clearFormDraft(FORM_DRAFT_KEYS.addChild);
});

describe("AddChildSheet («ضيف ابن» in place)", () => {
  it("saves the child and hands the new id back instead of navigating away", async () => {
    state.mutateAsync.mockResolvedValue({
      id: "child-new",
      education_curriculum_id: null,
      education_level_id: null,
    });
    const onCreated = vi.fn();
    render(<AddChildSheet onClose={vi.fn()} onCreated={onCreated} />);

    expect(screen.getByText("studentMatch.addChild")).toBeTruthy();
    fireEvent.click(screen.getByText("common.save"));

    await waitFor(() =>
      expect(onCreated).toHaveBeenCalledWith({
        id: "child-new",
        education_curriculum_id: null,
        education_level_id: null,
      }),
    );
    expect(state.toast).toHaveBeenCalledWith("familyMembers.saved");
  });

  it("keeps the sheet open with a clear error when saving fails", async () => {
    state.mutateAsync.mockRejectedValue(new Error("boom"));
    const onCreated = vi.fn();
    render(<AddChildSheet onClose={vi.fn()} onCreated={onCreated} />);

    fireEvent.click(screen.getByText("common.save"));

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();
  });

  it("keeps what was typed when the sheet closes by mistake, and forgets it once saved", async () => {
    const first = render(<AddChildSheet onClose={vi.fn()} onCreated={vi.fn()} />);
    fireEvent.change(screen.getByLabelText("name"), { target: { value: "Layla" } });
    first.unmount();

    render(<AddChildSheet onClose={vi.fn()} onCreated={vi.fn()} />);
    expect((screen.getByLabelText("name") as HTMLInputElement).value).toBe("Layla");
    expect(screen.getByText("familyMembers.draftRestored")).toBeTruthy();

    state.mutateAsync.mockResolvedValue({
      id: "child-new",
      education_curriculum_id: null,
      education_level_id: null,
    });
    fireEvent.click(screen.getByText("common.save"));
    await waitFor(() => expect(state.toast).toHaveBeenCalled());
    cleanup();

    render(<AddChildSheet onClose={vi.fn()} onCreated={vi.fn()} />);
    expect((screen.getByLabelText("name") as HTMLInputElement).value).toBe("");
  });
});
