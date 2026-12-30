import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

const phone = vi.hoisted(() => ({ OS: "ios" }));
vi.mock("react-native", () => ({ Platform: phone, View: "view" }));
vi.mock("react-native-keyboard-controller", () => ({ KeyboardAvoidingView: "keyboard" }));

import { SheetKeyboardView } from "../SheetKeyboardView";

const src = path.resolve(__dirname, "../..");
const style = { flex: 1 } as const;

const keyboardFrameSheets: Record<string, number> = {
  "provider/DeclineSheet.tsx": 3,
  "provider/ScheduleDateSheet.tsx": 1,
  "ugc/UgcReportSheet.tsx": 2,
};

beforeEach(() => void (phone.OS = "ios"));

it("lifts a sheet above the iPhone keyboard", () => {
  const { type, props } = SheetKeyboardView({ style, children: "sheet" });
  expect(type).toBe("keyboard");
  expect(props).toEqual({ behavior: "padding", style, children: "sheet" });
});

it("is a plain view on Android", () => {
  phone.OS = "android";
  const { type, props } = SheetKeyboardView({ style, children: "sheet" });
  expect(type).toBe("view");
  expect(props).toEqual({ style, children: "sheet" });
});

describe("every sheet with a text field", () => {
  const sheets = readdirSync(src, { recursive: true, encoding: "utf8" })
    .filter((file) => file.endsWith(".tsx") && !file.includes("__tests__"))
    .map((file) => [file, readFileSync(path.join(src, file), "utf8")] as const)
    .filter(([, code]) => /<Modal\b[^]*<TextInput\b[^]*<\/Modal>/.test(code));

  it("is found", () => {
    expect(sheets.map(([file]) => path.basename(file))).toContain("UgcReportSheet.tsx");
  });

  it.each(sheets)("%s keeps the field and its buttons above the keyboard", (file, code) => {
    const modal = code.match(/<Modal\b[^]*<TextInput\b[^]*<\/Modal>/)![0];
    const keyboardFrames = [
      ...modal.matchAll(/<KeyboardSheetFrame\b[^]*?<\/KeyboardSheetFrame>/gs),
    ].map((match) => match[0]);
    const lifted =
      keyboardFrames.find((frame) => frame.includes("<TextInput")) ??
      modal.match(/<SheetKeyboardView\b[^]*<\/SheetKeyboardView>/)?.[0] ??
      "";
    expect(lifted).toContain("<TextInput");
    const modalButtons = modal.match(/<Button\b/g)?.length ?? 0;
    const liftedButtons = lifted.match(/<Button\b/g)?.length ?? 0;
    const tail = file.split("/").slice(-2).join("/");
    if (keyboardFrameSheets[tail] != null) {
      expect(liftedButtons).toBe(keyboardFrameSheets[tail]);
    } else {
      expect(liftedButtons).toBe(modalButtons);
    }
    const own = lifted.slice(0, lifted.indexOf(">"));
    expect(own).not.toMatch(/padding(Bottom|Vertical)?:/);
  });
});
