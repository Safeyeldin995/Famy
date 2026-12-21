// Light module: the tutors route reads these in validateSearch, so they must not pull the directory helpers.

/** Tracks with no school curriculum, matched by subject code prefix. */
export type DirectoryTrack = "quran" | "music" | "languages";

/**
 * Tracks offered online (29 Nov 2026): Quran and languages. Music is at home only,
 * so it is not an online track (its tutors are not online-eligible either).
 */
export const DIRECTORY_TRACKS: readonly DirectoryTrack[] = ["quran", "languages"] as const;
