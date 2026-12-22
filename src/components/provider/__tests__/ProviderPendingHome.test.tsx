import { afterEach, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import i18n from "@/lib/i18n";
import { PendingHomeFixture } from "./fixtures/pendingHomeFixture";
import { PendingHomeView } from "../ProviderPendingHome";

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: i18n.getFixedT("ar"), i18n: { dir: () => "rtl" } }),
  initReactI18next: { type: "3rdParty", init: () => {} },
}));
vi.mock("@tanstack/react-router", () => ({
  useRouterState: () => false,
  Link: ({
    to,
    params,
    children,
    ...props
  }: {
    to: string;
    params?: { item: string };
    children: ReactNode;
  }) => (
    <a href={to.replace("$item", (params?.item ?? ""))} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("@/lib/db/queries", () => ({ useAvatarUrl: () => ({ data: "/signed-avatar-test.png" }) }));
afterEach(cleanup);

it("under review shows one status block and nothing locked to act on", () => {
  render(<PendingHomeFixture />);
  expect(screen.getByRole("heading", { name: "مرحبا منى" })).toBeTruthy();
  expect(screen.getByRole("heading", { name: "نراجع طلبك الآن" })).toBeTruthy();
  expect(screen.getByText("لا يلزمك شيء الآن")).toBeTruthy();
  expect(screen.getByText("قيد المراجعة")).toBeTruthy();
  expect(screen.getAllByRole("listitem")).toHaveLength(3);
  expect(screen.getAllByRole("link")).toHaveLength(2); // hours card + help row
  expect(screen.queryByText("مطلوب")).toBeNull();
  expect(screen.queryByText(/%/)).toBeNull();
});

it("uses the profile first name and signed photo", () => {
  render(
    <PendingHomeView
      fullName="  Sara Example  "
      avatarUrl="private-avatar-path"
      data={{ hours: true, photo: true, about: true, personal: true, reference: true, babysitting: false, needsBabysitting: false, elderCare: false, needsElderCare: false, subjects: false, needsSubjects: false }}
    />,
  );
  expect(screen.getByRole("heading", { name: "مرحبا Sara" })).toBeTruthy();
  expect(screen.getByAltText("").getAttribute("src")).toBe("/signed-avatar-test.png");
  expect(screen.getByRole("heading", { name: "نراجع طلبك الآن" })).toBeTruthy();
});
