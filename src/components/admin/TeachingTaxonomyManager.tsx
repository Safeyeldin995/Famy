import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { useQueryClient } from "@tanstack/react-query";
import { ConfirmCatalogButton } from "@/components/admin/CatalogControls";
import { adminErrorText } from "@/lib/admin/adminErrorText";
import { groupSubjectsByDoor } from "@/lib/admin/taxonomyGroups";
import {
  upsertTeachingTaxonomyRow,
  useTeachingCurricula,
  useTeachingLevels,
  useTeachingSubjects,
} from "@/lib/db/teaching-queries";
import { useAllServices } from "@/lib/db/provider-queries";
import { SESSION_DURATIONS_MIN } from "@/lib/tutoring/teachingCapabilities";

type TaxonomyRow = {
  id: string;
  code: string;
  name_en: string;
  name_ar: string;
  is_active: boolean;
  sort_order: number;
  max_session_duration_min?: number;
};

type Table = "teaching_curricula" | "teaching_levels" | "teaching_subjects";

function TaxonomySection({
  title,
  table,
  rows,
  includeMaxDuration,
  groupByDoor,
}: {
  title: string;
  table: Table;
  rows: TaxonomyRow[];
  includeMaxDuration?: boolean;
  /** Subjects only: show Quran, music, languages and school subjects apart (#705). */
  groupByDoor?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const services = useAllServices();
  const [serviceId, setServiceId] = useState("");
  const [code, setCode] = useState("");
  const [nameEn, setNameEn] = useState("");
  const [nameAr, setNameAr] = useState("");
  const [maxMin, setMaxMin] = useState(120);
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<
    Record<string, { name_en: string; name_ar: string; max?: number }>
  >({});

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ["teaching-curricula"] });
    qc.invalidateQueries({ queryKey: ["teaching-levels"] });
    qc.invalidateQueries({ queryKey: ["teaching-subjects"] });
  };

  // Every change goes live for all tutors and customers, so each one is confirmed
  // first; errors are shown in plain words, never the raw database text.
  const run = (write: Promise<unknown>, onDone?: () => void) => {
    setBusy(true);
    write
      .then(() => {
        toast.success(t("teaching.taxonomySaved"));
        onDone?.();
        invalidate();
      })
      .catch((error: unknown) =>
        toast.error(adminErrorText(t, error, t("common.somethingWentWrong"))),
      )
      .finally(() => setBusy(false));
  };

  const impact = t("teaching.taxonomyChangeImpact");

  const renderRow = (row: TaxonomyRow) => {
    const draft = drafts[row.id] ?? {
      name_en: row.name_en,
      name_ar: row.name_ar,
      max: row.max_session_duration_min,
    };
    const changed =
      draft.name_en !== row.name_en ||
      draft.name_ar !== row.name_ar ||
      (includeMaxDuration && draft.max !== row.max_session_duration_min);
    return (
      <li key={row.id} className="rounded-xl border border-border/50 p-2">
        <p className="text-[13px] font-bold uppercase text-muted-foreground">{row.code}</p>
        <div className="mt-1 grid gap-1 sm:grid-cols-2">
          <input
            value={draft.name_en}
            onChange={(e) =>
              setDrafts((current) => ({
                ...current,
                [row.id]: { ...draft, name_en: e.target.value },
              }))
            }
            className="h-9 rounded-lg border border-border px-2 text-[13px]"
          />
          <input
            dir="rtl"
            value={draft.name_ar}
            onChange={(e) =>
              setDrafts((current) => ({
                ...current,
                [row.id]: { ...draft, name_ar: e.target.value },
              }))
            }
            className="h-9 rounded-lg border border-border px-2 text-[13px]"
          />
        </div>
        {includeMaxDuration ? (
          <select
            value={draft.max ?? 120}
            onChange={(e) =>
              setDrafts((current) => ({
                ...current,
                [row.id]: { ...draft, max: Number(e.target.value) },
              }))
            }
            className="mt-1 h-9 rounded-lg border border-border px-2 text-[13px]"
          >
            {SESSION_DURATIONS_MIN.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        ) : null}
        <div className="mt-1 flex gap-2">
          <ConfirmCatalogButton
            description={impact}
            disabled={busy || !changed || !draft.name_en.trim() || !draft.name_ar.trim()}
            className="text-[13px] font-bold text-brand-text disabled:opacity-40"
            onConfirm={() =>
              run(
                upsertTeachingTaxonomyRow(table, {
                  id: row.id,
                  name_en: draft.name_en.trim(),
                  name_ar: draft.name_ar.trim(),
                  max_session_duration_min: draft.max,
                }),
              )
            }
          >
            {t("common.save")}
          </ConfirmCatalogButton>
          <ConfirmCatalogButton
            description={impact}
            disabled={busy}
            className="text-[13px] font-bold disabled:opacity-40"
            onConfirm={() =>
              run(
                upsertTeachingTaxonomyRow(table, {
                  id: row.id,
                  name_en: row.name_en,
                  name_ar: row.name_ar,
                  is_active: !row.is_active,
                }),
              )
            }
          >
            {row.is_active ? t("teaching.deactivate") : t("teaching.activate")}
          </ConfirmCatalogButton>
        </div>
      </li>
    );
  };

  return (
    <section className="rounded-[18px] bg-surface p-5">
      <h3 className="text-[13px] font-bold uppercase tracking-widest text-muted-foreground">{title}</h3>
      {groupByDoor ? (
        groupSubjectsByDoor(rows).map((group) => (
          <div key={group.door} className="mt-3">
            <h4 className="text-[13px] font-extrabold">{t(`teaching.taxonomyDoor.${group.door}`)}</h4>
            <ul className="mt-2 space-y-2">{group.rows.map(renderRow)}</ul>
          </div>
        ))
      ) : (
        <ul className="mt-3 space-y-2">{rows.map(renderRow)}</ul>
      )}
      <div className="mt-3 grid gap-2">
        <input
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t("teaching.code")}
          className="h-9 rounded-lg border border-border px-2 text-[13px]"
        />
        <input
          value={nameEn}
          onChange={(e) => setNameEn(e.target.value)}
          placeholder={t("teaching.nameEn")}
          className="h-9 rounded-lg border border-border px-2 text-[13px]"
        />
        <input
          dir="rtl"
          value={nameAr}
          onChange={(e) => setNameAr(e.target.value)}
          placeholder={t("teaching.nameAr")}
          className="h-9 rounded-lg border border-border px-2 text-[13px]"
        />
        {includeMaxDuration ? (
          <select
            value={maxMin}
            onChange={(e) => setMaxMin(Number(e.target.value))}
            className="h-9 rounded-lg border border-border px-2 text-[13px]"
          >
            {SESSION_DURATIONS_MIN.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        ) : null}
        {includeMaxDuration ? (
          <select
            value={serviceId}
            onChange={(e) => setServiceId(e.target.value)}
            aria-label={t("teaching.subjectService")}
            className="h-9 rounded-lg border border-border px-2 text-[13px]"
          >
            <option value="">{t("teaching.subjectServicePlaceholder")}</option>
            {(services.data ?? []).map((service) => (
              <option key={service.id} value={service.id}>
                {i18n.language.startsWith("ar")
                  ? service.name_ar || service.name_en
                  : service.name_en}
              </option>
            ))}
          </select>
        ) : null}
        <ConfirmCatalogButton
          description={impact}
          disabled={
            busy ||
            !code.trim() ||
            !nameEn.trim() ||
            !nameAr.trim() ||
            (includeMaxDuration && !serviceId)
          }
          className="h-9 rounded-lg bg-brand text-[13px] font-extrabold text-brand-foreground disabled:opacity-50"
          onConfirm={() =>
            run(
              upsertTeachingTaxonomyRow(table, {
                code: code.trim(),
                name_en: nameEn.trim(),
                name_ar: nameAr.trim(),
                max_session_duration_min: maxMin,
                service_id: includeMaxDuration ? serviceId : undefined,
                sort_order: rows.length + 1,
              }),
              () => {
                setCode("");
                setNameEn("");
                setNameAr("");
                setServiceId("");
              },
            )
          }
        >
          {t("teaching.addEntry")}
        </ConfirmCatalogButton>
      </div>
    </section>
  );
}

export function TeachingTaxonomyManager() {
  const { t } = useTranslation();
  const curricula = useTeachingCurricula(true);
  const levels = useTeachingLevels(true);
  const subjects = useTeachingSubjects(true);
  return (
    <div className="mt-8 space-y-4">
      <h2 className="text-[17px] font-bold">{t("teaching.taxonomyTitle")}</h2>
      <TaxonomySection
        title={t("teaching.subjects")}
        table="teaching_subjects"
        rows={subjects.data ?? []}
        includeMaxDuration
        groupByDoor
      />
      <TaxonomySection
        title={t("teaching.levels")}
        table="teaching_levels"
        rows={levels.data ?? []}
      />
      <TaxonomySection
        title={t("teaching.curricula")}
        table="teaching_curricula"
        rows={curricula.data ?? []}
      />
    </div>
  );
}
