import type { ReactNode } from "react";
import { AdminStatusBadge } from "./AdminStatusBadge";
import type { AdminTone } from "./statusTones";

/** The one page header: title, an optional status pill and one primary action. */
export function AdminPageHeader({
  title,
  status,
  primaryAction,
}: {
  title: string;
  status?: { tone: AdminTone; label: string };
  primaryAction?: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex min-w-0 flex-wrap items-center gap-3">
        <h1 className="min-w-0 break-words text-[26px] font-bold leading-snug text-foreground">
          {title}
        </h1>
        {status ? <AdminStatusBadge tone={status.tone}>{status.label}</AdminStatusBadge> : null}
      </div>
      {primaryAction ? <div className="shrink-0">{primaryAction}</div> : null}
    </div>
  );
}
