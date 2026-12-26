// @vitest-environment jsdom
/**
 * A provider cannot join without her ID, so its upload must not hang. On iPhone a picker opened
 * over the closing chooser is refused without an answer: it opens once the chooser is gone
 * (`onDismiss`). One pick at a time, or an older photo could replace a newer one.
 */
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
const chooser = vi.hoisted(() => ({
  visible: false,
  onDismiss: undefined as (() => void) | undefined,
}));
const native = vi.hoisted(() => ({
  camera: vi.fn(),
  photos: vi.fn(),
  file: vi.fn(),
  permission: vi.fn(),
}));

type Props = {
  children?: ReactNode;
  label?: string;
  accessibilityLabel?: string;
  loading?: boolean;
  disabled?: boolean;
  onPress?: () => void;
};
function button({ children, label, accessibilityLabel, loading, disabled, onPress }: Props) {
  return createElement(
    "button",
    {
      "data-label": label ?? accessibilityLabel,
      disabled: !!(loading || disabled),
      onClick: onPress,
    },
    children,
  );
}
function box({ children }: Props) {
  return createElement("div", null, children);
}

vi.mock("react-native", () => ({
  Platform: phone,
  ActivityIndicator: () => null,
  Linking: { openSettings: vi.fn() },
  Modal: (props: { visible: boolean; onDismiss?: () => void; children?: ReactNode }) => {
    Object.assign(chooser, { visible: props.visible, onDismiss: props.onDismiss });
    return props.visible ? props.children : null;
  },
  Pressable: button,
  View: box,
  StyleSheet: { create: (s: unknown) => s },
}));
vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("lucide-react-native", () => ({
  Check: () => null,
  FileText: () => null,
  IdCard: () => null,
  Plus: () => null,
}));
vi.mock("expo-image-picker", () => ({
  requestCameraPermissionsAsync: native.permission,
  launchCameraAsync: native.camera,
  launchImageLibraryAsync: native.photos,
}));
vi.mock("expo-document-picker", () => ({ getDocumentAsync: native.file }));
vi.mock("@/ui/Button", () => ({ Button: button }));
vi.mock("@/ui/Text", () => ({ Text: box }));
vi.mock("@/ui/theme", () => ({ colors: {}, radius: {}, space: {} }));
vi.mock("../provider/cards", () => ({ proCard: {} }));

import { DocumentUploadCard } from "../provider/DocumentUploadCard";

const UPLOAD = "providerDocuments.upload";
const ERROR = "common.somethingWentWrong";
const SOURCES = [
  ["camera", "providerDocuments.takePhoto"],
  ["photos", "providerDocuments.chooseFromPhotos"],
  ["file", "providerDocuments.uploadPdf"],
] as const;
const picked = { canceled: false, assets: [{ uri: "file:///id.jpg", name: "id.jpg" }] };

let root: Root;
const onPick = vi.fn();
const find = (label: string) =>
  document.querySelector<HTMLButtonElement>(`[data-label="${label}"]`)!;
const tap = (label: string) => act(async () => find(label).click());
const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const chooserIsGone = () => act(async () => chooser.onDismiss?.());
const text = () => document.body.textContent;

async function show(kind: { compact?: boolean; tile?: { hint: string; doneHint: string } } = {}) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root.render(
      <DocumentUploadCard title="ID" statusLabel="" captured={false} onPick={onPick} {...kind} />,
    ),
  );
}
async function choose(label: string) {
  await show();
  await tap(UPLOAD);
  await tap(label);
  expect(chooser.visible).toBe(false);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  phone.OS = "ios";
  onPick.mockReset().mockResolvedValue(undefined);
  native.permission.mockReset().mockResolvedValue({ granted: true });
  for (const [source] of SOURCES) native[source].mockReset().mockResolvedValue(picked);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.useRealTimers();
});

describe.each(SOURCES)("iPhone, %s", (source, label) => {
  it("opens once the chooser is gone, however long that takes", async () => {
    await choose(label);
    await wait(5000);
    expect(native[source]).not.toHaveBeenCalled();
    expect(find(UPLOAD).disabled).toBe(false);
    await chooserIsGone();
    expect(native[source]).toHaveBeenCalledOnce();
    expect(onPick).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ uri: "file:///id.jpg" }),
    );
    expect(find(UPLOAD).disabled).toBe(false);
  });

  it("gives the button back after a cancel, with no error", async () => {
    native[source].mockResolvedValue({ canceled: true, assets: null });
    await choose(label);
    await chooserIsGone();
    expect(native[source]).toHaveBeenCalledOnce();
    expect(onPick).not.toHaveBeenCalled();
    expect(find(UPLOAD).disabled).toBe(false);
    expect(text()).not.toContain(ERROR);
  });

  it("gives the button back after a failure, with the error", async () => {
    native[source].mockRejectedValue(new Error("no view controller"));
    await choose(label);
    await chooserIsGone();
    expect(find(UPLOAD).disabled).toBe(false);
    expect(text()).toContain(ERROR);
  });

  it("starts no second pick while one is pending, however long, and uploads once", async () => {
    let answer!: (value: unknown) => void;
    native[source].mockReturnValue(new Promise((resolve) => (answer = resolve)));
    await choose(label);
    await chooserIsGone();
    // A photo from iCloud can still be loading long after the picker has closed.
    await wait(10 * 60_000);
    expect(find(UPLOAD).disabled).toBe(true);
    await tap(UPLOAD);
    expect(chooser.visible).toBe(false);
    await act(async () => answer(picked));
    expect(native[source]).toHaveBeenCalledOnce();
    expect(onPick).toHaveBeenCalledOnce();
    expect(find(UPLOAD).disabled).toBe(false);
  });
});

it("iPhone: a row with a small upload link starts no second pick either", async () => {
  let answer!: (value: unknown) => void;
  native.photos.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  await show({ compact: true });
  await tap(UPLOAD);
  await tap("providerDocuments.chooseFromPhotos");
  await chooserIsGone();
  await wait(60_000);
  expect(find(UPLOAD).disabled).toBe(true);
  await tap(UPLOAD);
  expect(chooser.visible).toBe(false);
  await act(async () => answer(picked));
  expect(native.photos).toHaveBeenCalledOnce();
  expect(onPick).toHaveBeenCalledOnce();
  expect(find(UPLOAD).disabled).toBe(false);
});

it("iPhone: a slow upload stays busy until it ends", async () => {
  onPick.mockReturnValue(new Promise(() => undefined));
  await choose("providerDocuments.chooseFromPhotos");
  await chooserIsGone();
  await wait(60_000);
  expect(find(UPLOAD).disabled).toBe(true);
});

it("iPhone: the compact link stays busy until the upload ends, including after a failure", async () => {
  onPick.mockRejectedValueOnce(new Error("no view controller"));
  native.photos.mockResolvedValueOnce(picked);
  await show({ compact: true });
  await tap(UPLOAD);
  await tap("providerDocuments.chooseFromPhotos");
  await chooserIsGone();
  expect(find(UPLOAD).disabled).toBe(false);
  expect(text()).toContain(ERROR);
  onPick.mockReturnValue(new Promise(() => undefined));
  await tap(UPLOAD);
  await tap("providerDocuments.chooseFromPhotos");
  await chooserIsGone();
  expect(find(UPLOAD).disabled).toBe(true);
});

it("iPhone: a refused camera permission gives the button back", async () => {
  native.permission.mockResolvedValue({ granted: false });
  await choose("providerDocuments.takePhoto");
  await chooserIsGone();
  expect(native.camera).not.toHaveBeenCalled();
  expect(find(UPLOAD).disabled).toBe(false);
  expect(text()).toContain("providerDocuments.cameraDenied");
});

it("iPhone: the apply tile has no chooser and opens the picker at once", async () => {
  await show({ tile: { hint: "", doneHint: "" } });
  await tap("providerDocuments.chooseFromPhotos");
  expect(native.photos).toHaveBeenCalledOnce();
});

it.each(SOURCES)("Android, %s: opens 350 ms after the choice, as before", async (source, label) => {
  phone.OS = "android";
  await choose(label);
  expect(find(UPLOAD).disabled).toBe(true);
  await wait(349);
  expect(native[source]).not.toHaveBeenCalled();
  await wait(1);
  expect(native[source]).toHaveBeenCalledOnce();
  expect(find(UPLOAD).disabled).toBe(false);
});
