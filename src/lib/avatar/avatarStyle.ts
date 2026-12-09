/**
 * What an avatar shows when the user has no photo (`profiles.avatar_style`).
 * Shared by the website and the app (`@shared/avatar/avatarStyle`).
 *
 * The value comes from the gender («النوع») chosen at sign-up: male or female.
 * Precedence: photo > illustrated man or woman > gender-neutral silhouette.
 * A missing or unknown value (older accounts, or the retired `initial`) shows
 * the neutral silhouette: gender is never guessed.
 */
export const AVATAR_STYLES = ["male", "female"] as const;

/** The gender picked at sign-up, stored as `profiles.avatar_style`. */
export type AvatarStyle = (typeof AVATAR_STYLES)[number];

/** The illustrated characters (`neutral` is the default silhouette). */
export type AvatarArtKind = AvatarStyle | "neutral";

export function normalizeAvatarStyle(value: unknown): AvatarStyle | null {
  return typeof value === "string" && (AVATAR_STYLES as readonly string[]).includes(value)
    ? (value as AvatarStyle)
    : null;
}

/** What to draw when there is no photo. */
export function avatarArtKind(style: unknown): AvatarArtKind {
  return normalizeAvatarStyle(style) ?? "neutral";
}
