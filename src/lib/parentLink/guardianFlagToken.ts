const TOKEN_SHAPE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True when the link carries a token shaped like the one in the parent's email. */
export function isGuardianFlagToken(token: string | null | undefined): boolean {
  return TOKEN_SHAPE.test((token ?? "").trim());
}
