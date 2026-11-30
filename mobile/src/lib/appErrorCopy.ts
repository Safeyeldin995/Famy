export type AppErrorCopy = { title: string; body: string; retry: string; home: string };

/** Picks the error-screen copy without depending on i18n having started. */
export function appErrorCopy(
  language: string | undefined,
  copies: { ar: AppErrorCopy; en: AppErrorCopy },
): AppErrorCopy {
  return language === "en" ? copies.en : copies.ar;
}
