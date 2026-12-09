/**
 * What an avatar shows when the user has no photo (`profiles.avatar_style`).
 * Shared by the website and the app (`@shared/avatar/avatarStyle`).
 *
 * Precedence: photo > chosen style > gender-neutral silhouette.
 * `initial` keeps the first letter of the name. A missing or unknown value
 * shows the neutral silhouette: gender is never guessed.
 */
export const AVATAR_STYLES = ["male", "female", "initial"] as const;

export type AvatarStyle = (typeof AVATAR_STYLES)[number];

/** The illustrated characters (`neutral` is the default silhouette). */
export type AvatarArtKind = "male" | "female" | "neutral";

export type AvatarFallback =
  { kind: "art"; art: AvatarArtKind } | { kind: "initial"; letter: string };

export function normalizeAvatarStyle(value: unknown): AvatarStyle | null {
  return typeof value === "string" && (AVATAR_STYLES as readonly string[]).includes(value)
    ? (value as AvatarStyle)
    : null;
}

/** First character of the name (whole grapheme for surrogate pairs), or "". */
export function avatarInitial(name: string | null | undefined): string {
  return Array.from((name ?? "").trim())[0] ?? "";
}

/** What to draw when there is no photo. */
export function avatarFallback(style: unknown, name?: string | null): AvatarFallback {
  const chosen = normalizeAvatarStyle(style);
  if (chosen === "initial") {
    const letter = avatarInitial(name);
    return letter ? { kind: "initial", letter } : { kind: "art", art: "neutral" };
  }
  if (chosen === "male" || chosen === "female") return { kind: "art", art: chosen };
  return { kind: "art", art: "neutral" };
}
