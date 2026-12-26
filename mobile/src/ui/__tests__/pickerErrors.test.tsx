// @vitest-environment jsdom
/** A picker that fails on the certificate and setup-photo forms must say so, not do nothing. */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

const native = vi.hoisted(() => ({ photos: vi.fn(), file: vi.fn() }));

type Props = {
  children?: ReactNode;
  label?: string;
  accessibilityLabel?: string;
  onPress?: () => void;
};
function button({ children, label, accessibilityLabel, onPress }: Props) {
  return createElement(
    "button",
    { "data-label": label ?? accessibilityLabel, onClick: onPress },
    children,
  );
}
function box({ children }: Props) {
  return createElement("div", null, children);
}

vi.mock("react-native", () => ({ Pressable: button, View: box }));
vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key, i18n: { language: "ar" } }),
}));
vi.mock("lucide-react-native", () => ({
  Award: () => null,
  BriefcaseBusiness: () => null,
  GraduationCap: () => null,
  Plus: () => null,
}));
vi.mock("expo-router", () => ({ router: { back: vi.fn() } }));
vi.mock("expo-image-picker", () => ({ launchImageLibraryAsync: native.photos }));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: native.file }));
vi.mock("@/lib/provider/credentialQueries", () => {
  const idle = { isPending: false, mutateAsync: vi.fn() };
  return {
    useMyCredentials: () => ({ data: { education: [], experience: [], certificates: [] } }),
    useCredentialMutations: () => ({
      education: idle,
      experience: idle,
      certificate: idle,
      remove: idle,
    }),
  };
});
vi.mock("@shared/provider/setupHelpers", () => ({
  extraChildPriceMax: () => 0,
  hasSharedWorkingHours: () => true,
  setupDateOfBirth: () => null,
}));
vi.mock("@/lib/settingsQueries", () => ({ useElderCareAllowCompanions: () => ({ data: false }) }));
vi.mock("@/ui/Page", () => ({ Field: () => null, QueryState: box, ui: {} }));
vi.mock("@/ui/Button", () => ({ Button: button }));
vi.mock("@/ui/Text", () => ({ Text: box }));
vi.mock("@/ui/Switch", () => ({ Switch: () => null }));
vi.mock("@/ui/PhoneField", () => ({ PhoneField: () => null }));
vi.mock("@/ui/provider/WeeklyHoursEditor", () => ({ WeeklyHoursEditor: () => null }));
vi.mock("../provider/BottomSheetSelect", () => ({ BottomSheetSelect: () => null }));
vi.mock("../provider/cards", () => ({ proCard: {} }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, space: {} }));

import { CredentialsEditor } from "../provider/CredentialsEditor";
import { SetupItemForm } from "../provider/SetupItemForm";

const ERROR = "common.somethingWentWrong";
let root: Root;
const tap = (label: string) =>
  act(async () => document.querySelector<HTMLElement>(`[data-label="${label}"]`)!.click());

async function show(screen: ReactNode) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(screen));
}
async function openCertificate() {
  await show(<CredentialsEditor kind="certificates" providerId="p1" />);
  await tap("providerCredentials.certificates.add");
}
const openSetupPhoto = () =>
  show(
    <SetupItemForm
      item="photo"
      snapshot={{}}
      references={[]}
      rules={[]}
      needsBabysitting={false}
      needsElderCare={false}
      ageGroups={[]}
      providerId="p1"
      profileId="u1"
      onSave={async () => undefined}
    />,
  );

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
});

it("certificate PDF: overlapping picks clear the error when the first returns a file", async () => {
  let finishFirst!: (value: unknown) => void;
  native.file
    .mockImplementationOnce(() => new Promise((resolve) => (finishFirst = resolve)))
    .mockRejectedValueOnce(new Error("already presenting"));
  await openCertificate();
  await tap("PDF");
  await tap("PDF");
  expect(native.file).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain(ERROR);
  await act(async () =>
    finishFirst({
      canceled: false,
      assets: [{ uri: "file:///cert.pdf", name: "cert.pdf", mimeType: "application/pdf" }],
    }),
  );
  expect(document.body.textContent).toContain("cert.pdf");
  expect(document.body.textContent).not.toContain(ERROR);
});

it.each([
  ["certificate photo", openCertificate, "providerCredentials.certificates.pickFile", "photos"],
  ["certificate PDF", openCertificate, "PDF", "file"],
  ["setup photo", openSetupPhoto, "providerApply.capture", "photos"],
] as const)("%s: a failed picker shows the error, and a new try clears it", async (...args) => {
  const [, open, label, source] = args;
  native[source].mockReset().mockRejectedValueOnce(new Error("no view controller"));
  await open();
  await tap(label);
  expect(document.body.textContent).toContain(ERROR);
  native[source].mockResolvedValueOnce({ canceled: true, assets: null });
  await tap(label);
  expect(native[source]).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).not.toContain(ERROR);
});
