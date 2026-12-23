import { useTranslation } from "react-i18next";
import { BookOpen, Music2, NotebookPen } from "lucide-react";
import { ICON_STROKE } from "@/lib/icons/constants";
import { currentLang } from "@/lib/i18n";
import { formatNumber } from "@/lib/format";
import { formatQuranRange, type LessonReport } from "@/lib/lessonReports/lessonReports";
import { TranslatedText } from "@/components/translation/TranslatedText";
import { translationKey, useTextTranslations } from "@/lib/translation/useTextTranslations";
import type { TextLang } from "@/lib/translation/textLanguage";

const UNDERSTANDING_TONE: Record<string, string> = {
  needs_support: "bg-warning/15 text-warning-text",
  good: "bg-brand/10 text-brand-text",
  excellent: "bg-success/15 text-success",
};

/** Read-only lesson report: what was covered, homework, rating, Quran ranges, music level. */
export function LessonReportView({
  report,
  tutorName,
}: {
  report: LessonReport;
  tutorName?: string | null;
}) {
  const { t } = useTranslation();
  const lang = currentLang();
  const num = (n: number) => formatNumber(n, lang);
  const textLang: TextLang = lang === "ar" ? "ar" : "en";
  // What the tutor wrote, in the reader's language (auto-translated).
  const translations = useTextTranslations("lesson_report", [report.id], textLang);
  const tr = (field: string) => translations.data?.get(translationKey(report.id, field));
  return (
    <div className="space-y-3" data-testid="lesson-report-view">
      {tutorName ? (
        <p className="text-pro-12 text-muted-foreground">
          {t("lessonReport.by", { name: tutorName })}
        </p>
      ) : null}
      <div>
        <p className="text-pro-12 font-bold text-muted-foreground">{t("lessonReport.covered")}</p>
        <TranslatedText
          authored={report.covered}
          translation={tr("covered")}
          lang={textLang}
          className="mt-0.5 whitespace-pre-line text-pro-14 text-foreground"
        />
      </div>
      <div>
        <p className="text-pro-12 font-bold text-muted-foreground">{t("lessonReport.homework")}</p>
        <TranslatedText
          authored={report.homework}
          translation={tr("homework")}
          lang={textLang}
          className="mt-0.5 whitespace-pre-line text-pro-14 text-foreground"
          fallback={t("lessonReport.noHomework")}
        />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p className="text-pro-12 font-bold text-muted-foreground">
          {t("lessonReport.understanding")}
        </p>
        <span
          className={`rounded-full px-3 py-1 text-pro-12 font-bold ${UNDERSTANDING_TONE[report.understanding] ?? ""}`}
        >
          {t(`lessonReport.understandingValues.${report.understanding}`)}
        </span>
      </div>
      {report.kind === "quran" && report.quran.length > 0 ? (
        <div className="space-y-1.5">
          <p className="flex items-center gap-1.5 text-pro-12 font-bold text-muted-foreground">
            <BookOpen className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            {t("lessonReport.quranTitle")}
          </p>
          <ul className="space-y-1">
            {report.quran.map((e, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-pro-14">
                <span className="rounded-full bg-surface-2 px-2.5 py-0.5 text-pro-12 font-bold">
                  {t(`lessonReport.quranKinds.${e.kind}`)}
                </span>
                <span className="tabular-nums">{formatQuranRange(e, lang, undefined, num)}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {report.kind === "music" && report.music_instrument ? (
        <div className="space-y-1">
          <p className="flex items-center gap-1.5 text-pro-12 font-bold text-muted-foreground">
            <Music2 className="h-4 w-4" strokeWidth={ICON_STROKE} aria-hidden />
            {t("lessonReport.musicTitle")}
          </p>
          <p className="text-pro-14">
            {t(`lessonReport.instruments.${report.music_instrument}`)}
            {report.music_level ? ` · ${t(`lessonReport.levels.${report.music_level}`)}` : ""}
          </p>
          {report.music_piece ? (
            <div className="flex items-start gap-1.5 text-pro-13 text-muted-foreground">
              <NotebookPen
                className="mt-0.5 h-4 w-4 shrink-0"
                strokeWidth={ICON_STROKE}
                aria-hidden
              />
              <TranslatedText
                authored={report.music_piece}
                translation={tr("music_piece")}
                lang={textLang}
              />
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
