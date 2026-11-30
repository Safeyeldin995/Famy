/** Title/subtitle i18n keys for app Discovery when `homeCategoryLessonSlug` is set. */
export function discoveryLessonGroupTitleKey(lessonGroup: string | null | undefined): string {
  switch (lessonGroup) {
    case "quran-lessons":
      return "home.doors.quranTitle";
    case "language-learning":
      return "home.doors.languagesTitle";
    case "music-lessons":
      return "home.doors.musicTitle";
    default:
      return "home.chooseService";
  }
}

export function discoveryLessonGroupTagKey(lessonGroup: string | null | undefined): string {
  switch (lessonGroup) {
    case "quran-lessons":
      return "home.doors.quranBody";
    case "language-learning":
      return "home.doors.languagesBody";
    case "music-lessons":
      return "home.doors.musicBody";
    default:
      return "";
  }
}