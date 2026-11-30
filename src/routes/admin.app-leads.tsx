import { createFileRoute } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { QueryError } from "@/components/famio/QueryError";
import { adminDate } from "@/components/admin/adminPresentation";
import { customerAreaLabel } from "@/components/famio/customerAreaLabel";
import {
  useAdminAppLaunchLeads,
  useSetAppLaunchLeadContacted,
} from "@/lib/db/admin-app-lead-queries";

export const Route = createFileRoute("/admin/app-leads")({
  component: AdminAppLeads,
});

const DOOR_TITLE_KEYS: Record<string, string> = {
  babysitting: "home.doors.babysitterTitle",
  music: "home.doors.musicTitle",
  quran: "home.doors.quranTitle",
  languages: "home.doors.languagesTitle",
  tutoring: "home.doors.tutorTitle",
};

/** «طلبات بلغني» (#727): visitors who want an at-home service before the app is out. */
function AdminAppLeads() {
  const { t, i18n } = useTranslation();
  const q = useAdminAppLaunchLeads();
  const setContacted = useSetAppLaunchLeadContacted();
  const [showAll, setShowAll] = useState(false);

  if (q.isLoading) return <p className="text-sm">{t("common.loading")}</p>;
  if (q.isError) return <QueryError onRetry={() => q.refetch()} />;

  const rows = (q.data ?? []).filter((row) => showAll || !row.contacted_at);
  const date = (iso: string) => adminDate(iso, i18n.language, false);

  const copy = async (phone: string) => {
    try {
      await navigator.clipboard.writeText(phone);
      toast.success(t("adminAppLeads.copied"));
    } catch {
      toast.error(t("adminAppLeads.error"));
    }
  };

  const toggle = (id: string, contacted: boolean) =>
    setContacted.mutate(
      { id, contacted },
      { onError: () => toast.error(t("adminAppLeads.error")) },
    );

  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-xs font-bold ${
      active ? "border-navy bg-navy text-navy-foreground" : "border-border bg-surface"
    }`;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold">{t("adminAppLeads.title")}</h1>
        <div className="flex gap-2">
          <button type="button" className={chip(!showAll)} onClick={() => setShowAll(false)}>
            {t("adminAppLeads.filterOpen")}
          </button>
          <button type="button" className={chip(showAll)} onClick={() => setShowAll(true)}>
            {t("adminAppLeads.filterAll")}
          </button>
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t("adminAppLeads.empty")}</p>
      ) : (
        <ul className="space-y-2">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex min-h-14 flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface px-4 py-3"
            >
              <div className="min-w-0">
                <p className="text-sm font-bold">
                  {t(DOOR_TITLE_KEYS[row.door] ?? row.door)}
                  {" · "}
                  {row.area === "other"
                    ? t("adminAppLeads.areaOther")
                    : customerAreaLabel(row.area, t)}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span dir="ltr" className="tabular-nums">
                    {row.phone}
                  </span>
                  {row.full_name ? ` · ${row.full_name}` : ""}
                  {" · "}
                  {date(row.created_at)}
                </p>
                {row.contacted_at ? (
                  <p className="text-xs font-bold text-success">
                    {t("adminAppLeads.contactedOn", { date: date(row.contacted_at) })}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  className="rounded-full border border-border px-3 py-1.5 text-xs font-bold"
                  onClick={() => void copy(row.phone)}
                >
                  {t("adminAppLeads.copyPhone")}
                </button>
                <button
                  type="button"
                  disabled={setContacted.isPending}
                  className="rounded-full bg-brand px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                  onClick={() => toggle(row.id, !row.contacted_at)}
                >
                  {row.contacted_at
                    ? t("adminAppLeads.undoContacted")
                    : t("adminAppLeads.markContacted")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
