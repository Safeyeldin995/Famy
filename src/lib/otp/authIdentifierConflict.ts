/** Error code the verify handler returns when auth refuses to create the user. */
export const NUMBER_UNAVAILABLE_ERROR = "number_unavailable" as const;

/**
 * True when auth.admin.createUser failed because the email or phone is already
 * held by another auth user (for example a deleted account). This is not a
 * wrong-code situation and must never be shown as one.
 */
export function isAuthIdentifierConflict(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  if (code === "email_exists" || code === "phone_exists") return true;
  return (
    typeof message === "string" &&
    /already (been )?registered|already exists/i.test(message) &&
    code === undefined
  );
}
