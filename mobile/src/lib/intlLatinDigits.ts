/**
 * Latin digits on iPhone, as on Android and the website. The app asks for them with
 * "ar-EG-u-nu-latn", but Hermes on iOS drops "-u-nu-latn" in every formatter
 * (PlatformIntlApple.mm: NumberFormat gives NSLocale only the locale without its extension,
 * DateTimeFormat overwrites "nu" with an empty option), so Arabic text comes back with
 * Arabic-Indic digits. This rewrites what the formatters return, and nothing else: text a
 * person typed never passes here. Where the platform honours the request nothing is installed.
 */
const latinDigits = (text: string) =>
  text.replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));

/** The Arabic-Indic number symbols go with the digits: 1,234.5 and a minus that stays in front. */
const latinNumber = (text: string) =>
  latinDigits(text)
    .replace(/٬/g, ",")
    .replace(/٫/g, ".")
    .replace(/\u061c-/g, "\u200e-");

/**
 * The app uses en-CA for "2026-12-25" date keys, but the language data of iOS 16.4 to 17
 * (Apple ICU-72, CLDR 42) writes it "12/25/2026" there.
 */
function isoDateKey(text: string, formatter: Intl.DateTimeFormat): string {
  const date = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text);
  if (!date || !formatter.resolvedOptions().locale.startsWith("en-CA")) return text;
  return `${date[3]}-${date[1].padStart(2, "0")}-${date[2].padStart(2, "0")}`;
}

type AnyFunction = (this: unknown, ...args: unknown[]) => unknown;

/** Replaces one method, keeping how it is defined. */
function wrap(target: object, name: string, change: (native: AnyFunction) => AnyFunction) {
  const property = Object.getOwnPropertyDescriptor(target, name)!;
  Object.defineProperty(target, name, { ...property, value: change(property.value) });
}

/** `format` is a getter that returns a function bound to its formatter. */
function wrapFormat<T extends object>(prototype: T, fix: (text: string, formatter: T) => string) {
  const property = Object.getOwnPropertyDescriptor(prototype, "format")!;
  Object.defineProperty(prototype, "format", {
    ...property,
    get(this: T) {
      const format = property.get!.call(this) as (value?: unknown) => string;
      return (value?: unknown) => fix(format(value), this);
    },
  });
}

export function installLatinDigits() {
  const asked = "ar-EG-u-nu-latn";
  const written =
    new Intl.NumberFormat(asked).format(1) +
    new Intl.DateTimeFormat(asked, { day: "numeric", timeZone: "Africa/Cairo" }).format(0);
  if (latinDigits(written) === written) return;

  wrapFormat(Intl.NumberFormat.prototype, latinNumber);
  wrapFormat(Intl.DateTimeFormat.prototype, (text, formatter) =>
    isoDateKey(latinDigits(text), formatter),
  );
  wrap(Intl.DateTimeFormat.prototype, "formatToParts", (native) => {
    return function (...args) {
      const parts = native.apply(this, args) as Intl.DateTimeFormatPart[];
      return parts.map((part) => ({ ...part, value: latinDigits(part.value) }));
    };
  });
  // Native too: they do not go through the Intl objects above.
  for (const name of ["toLocaleString", "toLocaleDateString", "toLocaleTimeString"]) {
    wrap(Date.prototype, name, (native) => {
      return function (...args) {
        return latinDigits(native.apply(this, args) as string);
      };
    });
  }
  wrap(Number.prototype, "toLocaleString", (native) => {
    return function (...args) {
      return latinNumber(native.apply(this, args) as string);
    };
  });
}

installLatinDigits();
