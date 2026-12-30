import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

describe("DateField locale", () => {
  it("asks the native picker for Latin digits in Arabic and en-GB in English", () => {
    const source = readFileSync(join(import.meta.dirname, "../DateField.tsx"), "utf8");
    expect(source).toMatch(/language\.startsWith\("ar"\)[\s\S]*ar-EG-u-nu-latn/);
    expect(source).toMatch(/:\s*"en-GB"/);
  });

  it("uses NSLocale localeIdentifier on iOS (RNDateTimePicker)", () => {
    const ios = readFileSync(
      join(
        import.meta.dirname,
        "../../../node_modules/@react-native-community/datetimepicker/ios/fabric/RNDateTimePickerComponentView.mm",
      ),
      "utf8",
    );
    expect(ios).toContain("initWithLocaleIdentifier");
  });
});