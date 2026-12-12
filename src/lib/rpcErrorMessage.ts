const KNOWN_MESSAGES: Array<[RegExp, string]> = [
  [/already have an open support request/i, "common.rpcErrors.openSupportRequest"],
  [/already progressed and can no longer be cancelled/i, "common.rpcErrors.bookingProgressed"],
  [/no-show can only be reported while/i, "common.rpcErrors.noShowWindow"],
];

/** i18n key for a failed RPC. Known database messages get their own text; the rest fall back to the generic one. */
export function rpcErrorKey(error: unknown): string {
  const message =
    error && typeof error === "object" && "message" in error
      ? String((error as { message?: unknown }).message ?? "")
      : String(error ?? "");
  for (const [pattern, key] of KNOWN_MESSAGES) if (pattern.test(message)) return key;
  return "common.somethingWentWrong";
}
