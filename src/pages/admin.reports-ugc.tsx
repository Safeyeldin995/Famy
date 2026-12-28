import { AdminEmptyState } from "@/components/admin/AdminEmptyState";
import { AdminFilterPills } from "@/components/admin/AdminFilterPills";
import { AdminPage } from "@/components/admin/AdminPage";
import { AdminReasonSheet } from "@/components/admin/AdminReasonSheet";
import { AdminLink as Link } from "@/components/admin/AdminNavigation";
import { operationDate } from "@/components/admin/operations";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  resolveAdminReportsUgcTab,
  type AdminReportsUgcTab,
} from "@/pages/admin.reports-ugc.search";
import {
  OpsList,
  OpsSkeleton,
  opsButton,
  opsDanger,
  opsPrimary,
} from "@/components/admin/ops/OpsKit";
import { AdminQueryError } from "@/components/admin/AdminQueryError";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";

type UgcRow = {
  id: string;
  subject_type: string;
  reason: string;
  detail: string | null;
  message_id: string | null;
  conversation_id: string | null;
  review_id: string | null;
  booking_id: string | null;
  reporter_role: string;
  reported_by: string;
  created_at: string;
};

type UgcEnriched = UgcRow & {
  messageBody: string | null;
  review: { comment: string | null; rating: number; provider_id: string } | null;
  threadMessages: { body: string }[];
};

type ChatBlockRow = {
  id: string;
  conversation_id: string | null;
  customer_id: string;
  provider_user_id: string;
  blocked_by: string;
  blocked_by_name: string;
  created_at: string;
};

type IncidentRow = {
  id: string;
  provider_id: string;
  booking_id: string | null;
  kind: string;
  severity: string;
  description: string | null;
  created_at: string;
  provider: { profile: { full_name: string | null } | null } | null;
};

async function fetchOpenIncidents(): Promise<IncidentRow[]> {
  const { data, error } = await supabase
    .from("provider_incidents")
    .select(
      "id, provider_id, booking_id, kind, severity, description, created_at, provider:providers(profile:profiles(full_name))",
    )
    .in("status", ["open", "investigating"])
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  return (data ?? []) as unknown as IncidentRow[];
}

async function fetchAdminChatBlocks(): Promise<ChatBlockRow[]> {
  const { data, error } = await supabase.rpc("admin_list_chat_blocks");
  if (error) throw error;
  return (data ?? []) as ChatBlockRow[];
}

async function fetchOpenUgcReports(): Promise<UgcEnriched[]> {
  const { data, error } = await supabase
    .from("ugc_reports" as never)
    .select(
      "id, subject_type, reason, detail, message_id, conversation_id, review_id, booking_id, reporter_role, reported_by, created_at",
    )
    .eq("status", "open")
    .order("created_at", { ascending: true })
    .limit(100);
  if (error) throw error;
  const rows = (data ?? []) as UgcRow[];

  return Promise.all(
    rows.map(async (row) => {
      const enriched: UgcEnriched = {
        ...row,
        messageBody: null,
        review: null,
        threadMessages: [],
      };
      if (row.message_id) {
        const { data: msg } = await supabase
          .from("messages")
          .select("body")
          .eq("id", row.message_id)
          .maybeSingle();
        enriched.messageBody = (msg as { body?: string } | null)?.body ?? null;
      }
      if (row.review_id) {
        const { data: review } = await supabase
          .from("reviews")
          .select("comment, rating, provider_id")
          .eq("id", row.review_id)
          .maybeSingle();
        enriched.review = review as UgcEnriched["review"];
      }
      if (row.conversation_id) {
        const { data: msgs } = await supabase
          .from("messages")
          .select("body")
          .eq("conversation_id", row.conversation_id)
          .order("created_at", { ascending: false })
          .limit(5);
        enriched.threadMessages = (msgs ?? []) as { body: string }[];
      }
      return enriched;
    }),
  );
}

const routeApi = getRouteApi("/admin/reports-ugc");

export function AdminReportsUgc() {
  const { t, i18n } = useTranslation();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const search = routeApi.useSearch();
  const tab = resolveAdminReportsUgcTab(search.tab);
  const setTab = (next: AdminReportsUgcTab) =>
    void navigate({ to: "/admin/reports-ugc", search: { tab: next } });
  const [sheet, setSheet] = useState<{
    kind:
      "resolve" | "dismiss" | "hide_review" | "unblock" | "resolve_incident" | "dismiss_incident";
    reportId: string;
    reviewId?: string;
    blockId?: string;
  } | null>(null);

  const q = useQuery({
    queryKey: ["admin-ugc-reports"],
    queryFn: fetchOpenUgcReports,
  });

  const incidentsQ = useQuery({
    queryKey: ["admin-provider-incidents"],
    queryFn: fetchOpenIncidents,
  });

  const blocksQ = useQuery({
    queryKey: ["admin-chat-blocks"],
    queryFn: fetchAdminChatBlocks,
  });

  const resolve = useMutation({
    mutationFn: async ({
      reportId,
      status,
      notes,
    }: {
      reportId: string;
      status: "resolved" | "dismissed";
      notes: string;
    }) => {
      const { error } = await supabase.rpc("admin_resolve_ugc_report", {
        p_report_id: reportId,
        p_status: status,
        p_admin_notes: notes,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("adminOps.actionSuccess"));
      void qc.invalidateQueries({ queryKey: ["admin-ugc-reports"] });
      void qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
      setSheet(null);
    },
    onError: () => toast.error(t("adminOps.actionError")),
  });

  const closeIncident = useMutation({
    mutationFn: async ({
      incidentId,
      status,
      notes,
    }: {
      incidentId: string;
      status: "resolved" | "dismissed";
      notes: string;
    }) => {
      const { error } = await supabase.rpc("admin_close_provider_incident", {
        p_incident_id: incidentId,
        p_status: status,
        p_admin_notes: notes,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("adminOps.actionSuccess"));
      void qc.invalidateQueries({ queryKey: ["admin-provider-incidents"] });
      void qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
      setSheet(null);
    },
    onError: () => toast.error(t("adminOps.actionError")),
  });

  const adminUnblock = useMutation({
    mutationFn: async ({ blockId, notes }: { blockId: string; notes: string }) => {
      const { error } = await supabase.rpc("admin_unblock_chat_block", {
        p_block_id: blockId,
        p_admin_notes: notes,
      });
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success(t("adminOps.actionSuccess"));
      void qc.invalidateQueries({ queryKey: ["admin-chat-blocks"] });
      setSheet(null);
    },
    onError: () => toast.error(t("adminOps.actionError")),
  });

  const hideReview = useMutation({
    mutationFn: async ({
      reviewId,
      reportId,
      notes,
    }: {
      reviewId: string;
      reportId: string;
      notes: string;
    }) => {
      const { error: hideError } = await supabase.rpc("admin_hide_ugc_review", {
        p_review_id: reviewId,
        p_admin_notes: notes,
      });
      if (hideError) throw hideError;
      const { error: resolveError } = await supabase.rpc("admin_resolve_ugc_report", {
        p_report_id: reportId,
        p_status: "resolved",
        p_admin_notes: notes,
      });
      if (resolveError) {
        return { reportStillOpen: true as const };
      }
      return { reportStillOpen: false as const };
    },
    onSuccess: (result) => {
      if (result.reportStillOpen) {
        toast.error(t("admin.reportsUgc.hideReviewReportOpen"));
      } else {
        toast.success(t("adminOps.actionSuccess"));
      }
      void qc.invalidateQueries({ queryKey: ["admin-ugc-reports"] });
      void qc.invalidateQueries({ queryKey: ["admin", "work-queue"] });
      setSheet(null);
    },
    onError: () => toast.error(t("adminOps.actionError")),
  });

  const busy =
    resolve.isPending || hideReview.isPending || adminUnblock.isPending || closeIncident.isPending;

  const active = tab === "reports" ? q : tab === "incidents" ? incidentsQ : blocksQ;
  const emptyKey = { reports: "noOpen", incidents: "noIncidents", blocks: "noBlocks" }[tab];

  return (
    <AdminPage>
      <AdminFilterPills
        value={tab}
        onChange={setTab}
        options={[
          { value: "reports", label: t("admin.reportsUgc.tabReports"), count: q.data?.length },
          {
            value: "incidents",
            label: t("admin.reportsUgc.tabIncidents"),
            count: incidentsQ.data?.length,
          },
          { value: "blocks", label: t("admin.reportsUgc.tabBlocks"), count: blocksQ.data?.length },
        ]}
      />
      {active.isLoading ? (
        <OpsSkeleton />
      ) : active.isError ? (
        <AdminQueryError message={t("common.error")} onRetry={() => void active.refetch()} />
      ) : !active.data?.length ? (
        <AdminEmptyState title={t(`admin.reportsUgc.${emptyKey}`)} />
      ) : tab === "incidents" ? (
        <OpsList
          label={t("admin.reportsUgc.tabIncidents")}
          rows={incidentsQ.data ?? []}
          rowKey={(row) => row.id}
          columns={[
            {
              key: "incident",
              header: t("admin.reportsUgc.incident"),
              cell: (row) => (
                <div>
                  <Link
                    to="/admin/provider/$id"
                    params={{ id: row.provider_id }}
                    className="inline-flex min-h-8 items-center font-bold text-brand-text hover:underline"
                  >
                    {row.provider?.profile?.full_name || t("admin.reportsUgc.viewProvider")}
                  </Link>
                  <p className="text-[13px] text-muted-foreground">
                    {row.kind} · {operationDate(row.created_at, i18n.language)}
                  </p>
                  {row.booking_id ? (
                    <Link
                      to="/admin/bookings"
                      search={{ booking: row.booking_id }}
                      className="inline-flex min-h-8 items-center text-[13px] font-bold text-brand-text hover:underline"
                    >
                      {t("admin.reportsUgc.viewBooking")}
                    </Link>
                  ) : null}
                </div>
              ),
            },
            {
              key: "severity",
              header: t("admin.reportsUgc.severity"),
              cell: (row) => t(`admin.reportsUgc.severities.${row.severity}`),
            },
            {
              key: "detail",
              header: t("admin.reportsUgc.detail"),
              className: "max-w-[24rem]",
              cell: (row) => <p className="break-words">{row.description}</p>,
            },
          ]}
          actions={(row) => (
            <>
              <button
                type="button"
                className={opsPrimary}
                onClick={() => setSheet({ kind: "resolve_incident", reportId: row.id })}
              >
                {t("admin.reportsUgc.resolve")}
              </button>
              <button
                type="button"
                className={opsButton}
                onClick={() => setSheet({ kind: "dismiss_incident", reportId: row.id })}
              >
                {t("admin.reportsUgc.dismissIncident")}
              </button>
            </>
          )}
        />
      ) : tab === "blocks" ? (
        <OpsList
          label={t("admin.reportsUgc.tabBlocks")}
          rows={blocksQ.data ?? []}
          rowKey={(row) => row.id}
          columns={[
            {
              key: "by",
              header: t("admin.reportsUgc.blockedBy"),
              cell: (row) => (
                <span className="font-bold">{row.blocked_by_name || row.blocked_by}</span>
              ),
            },
            {
              key: "when",
              header: t("admin.ops.time"),
              cell: (row) => operationDate(row.created_at, i18n.language),
            },
          ]}
          actions={(row) => (
            <button
              type="button"
              className={opsButton}
              onClick={() => setSheet({ kind: "unblock", reportId: row.id, blockId: row.id })}
            >
              {t("admin.reportsUgc.unblock")}
            </button>
          )}
        />
      ) : (
        <OpsList
          label={t("admin.reportsUgc.tabReports")}
          rows={q.data ?? []}
          rowKey={(row) => row.id}
          columns={[
            {
              key: "report",
              header: t("admin.ops.report"),
              cell: (row) => (
                <div>
                  <p className="font-bold">
                    {t(`admin.reportsUgc.subjectTypes.${row.subject_type}`)} ·{" "}
                    {t(`admin.reportsUgc.reasons.${row.reason}`)}
                  </p>
                  <p className="text-[13px] text-muted-foreground">
                    {t("admin.reportsUgc.reporter")}:{" "}
                    {t(`admin.reportsUgc.roles.${row.reporter_role}`, {
                      defaultValue: row.reporter_role,
                    })}{" "}
                    · {operationDate(row.created_at, i18n.language)}
                  </p>
                  <div className="flex flex-wrap gap-3 text-[13px]">
                    {row.booking_id ? (
                      <Link
                        to="/admin/bookings"
                        search={{ booking: row.booking_id }}
                        className="inline-flex min-h-8 items-center font-bold text-brand-text hover:underline"
                      >
                        {t("admin.reportsUgc.viewBooking")}
                      </Link>
                    ) : null}
                    {row.review?.provider_id ? (
                      <Link
                        to="/admin/provider/$id"
                        params={{ id: row.review.provider_id }}
                        className="inline-flex min-h-8 items-center font-bold text-brand-text hover:underline"
                      >
                        {t("admin.reportsUgc.viewProvider")}
                      </Link>
                    ) : null}
                  </div>
                </div>
              ),
            },
            {
              key: "content",
              header: t("admin.ops.content"),
              className: "max-w-[24rem]",
              cell: (row) => (
                <div className="space-y-2 break-words">
                  {row.detail ? (
                    <p>
                      <span className="text-[13px] text-muted-foreground">
                        {t("admin.reportsUgc.detail")}:{" "}
                      </span>
                      {row.detail}
                    </p>
                  ) : null}
                  {row.messageBody ? (
                    <p className="rounded-lg bg-surface-2 p-2">{row.messageBody}</p>
                  ) : null}
                  {row.review ? (
                    <p className="rounded-lg bg-surface-2 p-2">
                      <span className="text-[13px] text-muted-foreground">
                        {t("admin.reportsUgc.reviewExcerpt")} ({row.review.rating}/5):{" "}
                      </span>
                      {row.review.comment || t("admin.reportsUgc.emptyReviewComment")}
                    </p>
                  ) : null}
                  {row.threadMessages.length ? (
                    <div className="space-y-1 rounded-lg bg-surface-2 p-2">
                      <p className="text-[13px] text-muted-foreground">
                        {t("admin.reportsUgc.threadExcerpt")}
                      </p>
                      {row.threadMessages.map((msg, i) => (
                        <p key={`${row.id}-msg-${i}`}>{msg.body}</p>
                      ))}
                    </div>
                  ) : null}
                </div>
              ),
            },
          ]}
          actions={(row) => (
            <>
              <button
                type="button"
                className={opsPrimary}
                onClick={() => setSheet({ kind: "resolve", reportId: row.id })}
              >
                {t("admin.reportsUgc.resolve")}
              </button>
              <button
                type="button"
                className={opsButton}
                onClick={() => setSheet({ kind: "dismiss", reportId: row.id })}
              >
                {t("admin.reportsUgc.dismiss")}
              </button>
              {row.review_id ? (
                <button
                  type="button"
                  className={opsDanger}
                  onClick={() =>
                    setSheet({ kind: "hide_review", reportId: row.id, reviewId: row.review_id! })
                  }
                >
                  {t("admin.reportsUgc.hideReview")}
                </button>
              ) : null}
            </>
          )}
        />
      )}
      {sheet ? (
        <AdminReasonSheet
          title={
            sheet.kind === "hide_review"
              ? t("admin.reportsUgc.hideReview")
              : sheet.kind === "unblock"
                ? t("admin.reportsUgc.unblock")
                : sheet.kind === "dismiss_incident"
                  ? t("admin.reportsUgc.dismissIncident")
                  : sheet.kind === "resolve" || sheet.kind === "resolve_incident"
                    ? t("admin.reportsUgc.resolve")
                    : t("admin.reportsUgc.dismiss")
          }
          description={
            sheet.kind === "hide_review"
              ? t("admin.reportsUgc.hideReviewNotes")
              : sheet.kind === "unblock"
                ? t("admin.reportsUgc.unblockNotes")
                : t("admin.reportsUgc.notesPlaceholder")
          }
          busy={busy}
          maxLength={2000}
          onClose={() => (!busy ? setSheet(null) : undefined)}
          onConfirm={(notes) => {
            if (sheet.kind === "unblock" && sheet.blockId) {
              adminUnblock.mutate({ blockId: sheet.blockId, notes });
              return;
            }
            if (sheet.kind === "hide_review" && sheet.reviewId) {
              hideReview.mutate({
                reviewId: sheet.reviewId,
                reportId: sheet.reportId,
                notes,
              });
              return;
            }
            if (sheet.kind === "resolve_incident" || sheet.kind === "dismiss_incident") {
              closeIncident.mutate({
                incidentId: sheet.reportId,
                status: sheet.kind === "resolve_incident" ? "resolved" : "dismissed",
                notes,
              });
              return;
            }
            resolve.mutate({
              reportId: sheet.reportId,
              status: sheet.kind === "resolve" ? "resolved" : "dismissed",
              notes,
            });
          }}
        />
      ) : null}
    </AdminPage>
  );
}
