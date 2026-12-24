import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createInstance } from "i18next";
import en from "@/lib/i18n/locales/en";

const state = vi.hoisted(() => ({
  review: { isLoading: false, isError: false, data: null as unknown, refetch: vi.fn() },
  mutate: vi.fn(),
}));

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: translations.t.bind(translations), i18n: translations }),
}));
vi.mock("sonner", () => ({ toast: { error: vi.fn() } }));
vi.mock("@/lib/db/queries", () => ({
  useBookingReview: () => state.review,
  useSubmitReview: () => ({ mutate: state.mutate, isPending: false }),
}));
vi.mock("@/components/famio/ui", () => ({
  PrimaryButton: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
  SecondaryButton: (props: React.ButtonHTMLAttributes<HTMLButtonElement>) => <button {...props} />,
}));

const translations = createInstance();
await translations.init({ lng: "en", resources: { en: { translation: en } } });

const { OnlineLessonRatingCard } = await import("../OnlineLessonRatingCard");

afterEach(() => {
  cleanup();
  state.review = { isLoading: false, isError: false, data: null, refetch: vi.fn() };
  state.mutate.mockReset();
});

describe("OnlineLessonRatingCard", () => {
  it("shows an error with retry, not an empty form, when the review cannot be loaded", () => {
    state.review = { ...state.review, isError: true };
    render(<OnlineLessonRatingCard bookingId="b1" providerId="p1" />);
    expect(screen.getByRole("alert").textContent).toBe(en.bookingDetail.reviewLoadFailed);
    expect(screen.queryByText(en.bookingDetail.submitReview)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: en.common.retry }));
    expect(state.review.refetch).toHaveBeenCalledTimes(1);
  });

  it("shows the submitted rating instead of the form", () => {
    state.review = { ...state.review, data: { rating: 4, comment: "great" } };
    render(<OnlineLessonRatingCard bookingId="b1" providerId="p1" />);
    expect(screen.getByText(en.bookingDetail.reviewSubmitted)).toBeTruthy();
    expect(screen.getByText("great")).toBeTruthy();
    expect(screen.queryByText(en.bookingDetail.submitReview)).toBeNull();
  });

  it("offers the form when there is no review and sends the chosen rating", () => {
    render(<OnlineLessonRatingCard bookingId="b1" providerId="p1" />);
    const send = screen.getByRole("button", { name: en.bookingDetail.submitReview }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    const stars = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") !== null);
    fireEvent.click(stars[stars.length - 1]);
    fireEvent.click(send);
    expect(state.mutate).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: "b1", providerId: "p1", rating: 5 }),
      expect.anything(),
    );
  });

  it("says the words are the problem when the review is refused for them", async () => {
    const { toast } = await import("sonner");
    render(<OnlineLessonRatingCard bookingId="b1" providerId="p1" />);
    const stars = screen.getAllByRole("button").filter((b) => b.getAttribute("aria-pressed") !== null);
    fireEvent.click(stars[0]);
    fireEvent.click(screen.getByRole("button", { name: en.bookingDetail.submitReview }));
    const { onError } = state.mutate.mock.calls[0][1];
    onError(new Error("abusive_language"));
    expect(toast.error).toHaveBeenLastCalledWith(en.ugc.abusiveText);
    onError(new Error("network"));
    expect(toast.error).toHaveBeenLastCalledWith(en.bookingDetail.reviewFailed);
  });
});
