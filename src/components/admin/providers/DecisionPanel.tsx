import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { AdminStatusBadge } from "@/components/admin/AdminStatusBadge";
import type { AdminTone } from "@/components/admin/statusTones";
import type { DecisionItem } from "./reviewItems";

function Row({ label, tone, value }: { label: string; tone: AdminTone; value: string }) {
  return (
    <div className="flex items-center justify-between gap-2 py-3">
      <dt className="text-[15px]">{label}</dt>
      <dd>
        <AdminStatusBadge tone={tone} className="text-[13px]">
          {value}
        </AdminStatusBadge>
      </dd>
    </div>
  );
}

/** Sticky «القرار» panel: counts per group, then whatever actions the page passes. */
export function DecisionPanel({
  items,
  missing,
  complete,
  showCounts,
  children,
}: {
  items: DecisionItem[];
  /** Translated provider-side requirements still missing. */
  missing: string[];
  complete: boolean;
  showCounts: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const groups = [
    ["document", t("adminReview.documents")],
    ["service", t("adminReview.services")],
    ["teaching", t("adminReview.teaching")],
    ["certificate", t("adminReview.certificates")],
  ] as const;
  return (
    <aside
      id="admin-approval-decision"
      aria-labelledby="admin-decision-title"
      className="rounded-[18px] bg-surface p-4 sm:p-5 lg:sticky lg:top-24"
    >
      <h2 id="admin-decision-title" className="text-[17px] font-bold">
        {t("adminReview.decision")}
      </h2>
      {showCounts ? (
        <dl className="mt-1 divide-y divide-border/60" aria-live="polite">
          {groups.map(([kind, label]) => {
            const own = items.filter((item) => item.kind === kind);
            if (own.length === 0) return null;
            const count = (decision: DecisionItem["decision"]) =>
              own.filter((item) => item.decision === decision).length;
            const rejected = count("rejected");
            const pending = count("pending");
            return (
              <Row
                key={kind}
                label={label}
                tone={rejected ? "danger" : pending ? "warning" : "success"}
                value={
                  rejected
                    ? t("adminReview.countRejected", { count: rejected })
                    : pending
                      ? t("adminReview.countPending", { count: pending })
                      : t("adminReview.countAccepted", { count: own.length })
                }
              />
            );
          })}
          <Row
            label={t("adminReview.requiredData")}
            tone={complete ? "success" : "danger"}
            value={complete ? t("adminReview.dataComplete") : t("adminReview.dataIncomplete")}
          />
        </dl>
      ) : null}
      {showCounts && missing.length > 0 ? (
        <ul className="mt-1 space-y-1 text-[13px] font-semibold text-destructive">
          {missing.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4 grid gap-2">{children}</div>
    </aside>
  );
}
