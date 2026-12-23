/**
 * After a failed background refresh React Query keeps the data but reports an error, not a
 * success. A page that waits for `isSuccess` then goes blank or loads forever.
 */
import type { ComponentType, ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";

/** The exact shape a real query has then (checked against React Query in readPolicy.test.tsx). */
const refreshFailed = <T,>(data: T) => ({
  data,
  isSuccess: false,
  isError: true,
  isLoading: false,
  isPending: false,
  error: new Error("Failed to fetch"),
  refetch: vi.fn(),
});
const mutation = { mutateAsync: vi.fn(), mutate: vi.fn(), isPending: false };
const service = {
  id: "s1",
  slug: "language-tutoring",
  name_ar: "x",
  name_en: "x",
  category: { slug: "languages" },
};
let item = "about";

vi.mock("react-i18next", async (original) => ({
  ...(await original<object>()),
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "en", dir: () => "ltr" } }),
}));
vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: object) => ({
    ...options,
    useParams: () => ({ item }),
    useSearch: () => ({}),
  }),
  notFound: vi.fn(),
  useNavigate: () => vi.fn(),
  Link: ({ children }: { children: ReactNode }) => <a>{children}</a>,
}));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<object>()),
  useQueryClient: () => ({}),
}));
vi.mock("@/integrations/supabase/client", () => ({ supabase: {} }));
vi.mock("@/lib/db/queries", () => ({ useAvatarUrl: () => ({ data: null }) }));
vi.mock("@/lib/db/provider-queries", () => ({
  useMyProvider: () => refreshFailed({ id: "p1", onboarding_status: "DRAFT" }),
  useProviderAvailability: () => refreshFailed([]),
  useReplaceAvailability: () => mutation,
}));
vi.mock("@/lib/provider/onboarding-queries", () => ({
  useOnboardingSnapshot: () => refreshFailed({ profile: { full_name: "Mona Adel" } }),
  useMyReferences: () => refreshFailed([]),
  useMySavedSelections: () =>
    refreshFailed({ services: [{ service_id: "s1", status: "pending" }], zones: [] }),
  usePhase1Services: () => refreshFailed([service]),
  useChildAgeGroups: () => refreshFailed([]),
  useReviewRoundStart: () => refreshFailed(null),
  useSubmitOnboarding: () => mutation,
  useSaveOnboardingSection: () => mutation,
  useSecureUploadDocument: () => mutation,
}));
vi.mock("@/lib/provider/useProviderSubmittable", () => ({
  useProviderSubmittable: () => refreshFailed(null),
}));
vi.mock("@/lib/provider/teachingReviewMessages", () => ({
  useTeachingReviewMessages: () => refreshFailed([]),
  teachingReviewMessages: () => ({}),
}));
vi.mock("@/lib/db/credential-queries", () => ({ useMyCredentials: () => refreshFailed([]) }));
vi.mock("@/lib/db/teaching-group-queries", () => ({ useSaveTeachingGroup: () => mutation }));
vi.mock("@/lib/db/teaching-queries", () => ({
  useMyTeachingCapabilities: () => refreshFailed([]),
  useTeachingSubjects: () => refreshFailed([]),
  useTeachingCurricula: () => refreshFailed([]),
  useTeachingLevels: () => refreshFailed([]),
  useTeachingSubjectServices: () => refreshFailed([]),
  useTeachingServiceLevels: () => refreshFailed([]),
  useRemoveTeachingCapability: () => mutation,
}));
vi.mock("@/components/provider/ProviderSetupForm", () => ({
  ProviderSetupForm: () => <p>setup form</p>,
}));
vi.mock("@/components/provider/GroupedTeachingSetup", () => ({
  GroupedTeachingSetup: () => <p>subjects form</p>,
}));
vi.mock("@/components/provider/CredentialsEditor", () => ({ CredentialsPage: () => null }));
vi.mock("@/components/provider/ProfileAvatar", () => ({ ProfileAvatar: () => null }));

const { ProviderPendingHome } = await import("@/components/provider/ProviderPendingHome");
const { Route } = await import("@/routes/pro.setup.$item");
const SetupPage = (Route as unknown as { component: ComponentType }).component;

afterEach(cleanup);

describe("a failed refresh keeps the page that is already on screen", () => {
  it("the pending provider home", () => {
    render(<ProviderPendingHome providerId="p1" />);
    expect(screen.getByText("providerApply.pending.hello")).toBeTruthy();
  });

  it("the provider setup form", () => {
    item = "about";
    render(<SetupPage />);
    expect(screen.getByText("setup form")).toBeTruthy();
  });

  it("the subjects setup form", () => {
    item = "subjects";
    render(<SetupPage />);
    expect(screen.getByText("subjects form")).toBeTruthy();
  });
});
