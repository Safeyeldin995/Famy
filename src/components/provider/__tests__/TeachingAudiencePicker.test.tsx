import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { TeachingAudiencePicker } from "../TeachingAudienceChips";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}));

afterEach(cleanup);

describe("TeachingAudiencePicker (#632)", () => {
  it("starts with nothing chosen and asks the tutor to choose", () => {
    render(<TeachingAudiencePicker value={null} onChange={() => {}} />);
    for (const name of ["languages.audienceKids", "languages.audienceAdults", "languages.audienceAll"])
      expect(screen.getByRole("button", { name }).getAttribute("aria-pressed")).toBe("false");
    expect(screen.getByRole("status").textContent).toContain("languages.audienceChoose");
  });

  it("reports the choice and hides the prompt once chosen", () => {
    const onChange = vi.fn();
    const { rerender } = render(<TeachingAudiencePicker value={null} onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: "languages.audienceAdults" }));
    expect(onChange).toHaveBeenCalledWith("adults");
    rerender(<TeachingAudiencePicker value="adults" onChange={onChange} />);
    expect(
      screen.getByRole("button", { name: "languages.audienceAdults" }).getAttribute("aria-pressed"),
    ).toBe("true");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
