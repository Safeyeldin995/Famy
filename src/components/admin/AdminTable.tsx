/**
 * Tables: AdminTable + AdminTableHead/Th/Body/Row/Td build a custom table with a
 * sticky header; AdminResponsiveTable (rows, columns, rowKey, actions) is a table
 * on wide screens and cards on phones.
 */
import type { MouseEvent, ReactNode } from "react";

export function AdminTable({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    // The table scrolls inside its own box, so the header row stays visible
    // while the owner scrolls a long list (#773).
    <div
      // A long table scrolls in this box, so keyboard users must be able to focus it.
      tabIndex={0}
      className={`focus-ring max-h-[75dvh] overflow-auto overscroll-x-contain rounded-[18px] bg-surface ${className}`}
    >
      <table className="w-full min-w-[640px] border-collapse text-sm [overflow-wrap:break-word]">
        {children}
      </table>
    </div>
  );
}

export function AdminTableHead({ children }: { children: ReactNode }) {
  return (
    <thead className="sticky top-0 z-10 bg-[#fbf9fa]">
      <tr className="border-b border-border text-start text-[13px] font-bold text-muted-foreground">
        {children}
      </tr>
    </thead>
  );
}

export function AdminTableTh({
  children,
  className = "",
}: {
  children?: ReactNode;
  className?: string;
}) {
  return (
    <th className={`whitespace-nowrap px-4 py-3 text-start font-bold ${className}`}>{children}</th>
  );
}

export function AdminTableBody({ children }: { children: ReactNode }) {
  return <tbody className="divide-y divide-border bg-surface">{children}</tbody>;
}

export function AdminTableRow({
  children,
  selected = false,
  onClick,
  testId,
}: {
  children: ReactNode;
  selected?: boolean;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  testId?: string;
}) {
  return (
    <tr
      data-testid={testId}
      onClick={onClick}
      className={`transition-colors ${onClick ? "cursor-pointer" : ""} ${
        selected ? "bg-brand/[0.06]" : "hover:bg-surface-2/60"
      }`}
    >
      {children}
    </tr>
  );
}

export function AdminTableTd({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return <td className={`px-4 py-3 align-middle text-sm ${className}`}>{children}</td>;
}

/** One column of {@link AdminResponsiveTable}. */
export type AdminColumn<T> = {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  /** The row's name: bold title line on a phone card. */
  primary?: boolean;
  /** A status badge: top end of a phone card. */
  badge?: boolean;
  /** Numbers, money, dates and phones never wrap. */
  nowrap?: boolean;
  align?: "start" | "end";
  className?: string;
};

/**
 * One list pattern for the admin (#773): a table from `md` up, with a header
 * that stays visible; below `md` every row becomes a card with its name, its
 * status, two or three label/value lines and full-width actions. No sideways
 * scroll on a phone.
 */
export function AdminResponsiveTable<T>({
  rows,
  columns,
  rowKey,
  actions,
  onRowClick,
  rowTestId,
  className = "",
}: {
  rows: T[];
  columns: AdminColumn<T>[];
  rowKey: (row: T) => string;
  actions?: (row: T) => ReactNode;
  /** A click anywhere on the row or card; links and buttons in it keep their own action. */
  onRowClick?: (row: T) => void;
  /** Marks every row and card (only one of the two is visible at a time). */
  rowTestId?: string;
  className?: string;
}) {
  const rowClick = onRowClick
    ? (row: T) => (event: MouseEvent<HTMLElement>) => {
        if ((event.target as HTMLElement).closest("a,button,input,select,textarea,label")) return;
        onRowClick(row);
      }
    : undefined;
  const primary = columns.find((c) => c.primary) ?? columns[0];
  const badge = columns.find((c) => c.badge);
  const rest = columns.filter((c) => c !== primary && c !== badge);
  // The table comes first in the page so "first match" lookups land on the
  // visible desktop copy; the phone cards follow it.
  return (
    <div className={className}>
      <div className="hidden md:block">
        <AdminTable>
          <AdminTableHead>
            {columns.map((c) => (
              <AdminTableTh key={c.key} className={c.align === "end" ? "text-end" : ""}>
                {c.header}
              </AdminTableTh>
            ))}
            {actions ? <AdminTableTh /> : null}
          </AdminTableHead>
          <AdminTableBody>
            {rows.map((row) => (
              <AdminTableRow key={rowKey(row)} testId={rowTestId} onClick={rowClick?.(row)}>
                {columns.map((c) => (
                  <AdminTableTd
                    key={c.key}
                    className={`${c.align === "end" ? "text-end" : ""} ${
                      c.nowrap
                        ? "whitespace-nowrap tabular-nums"
                        : "min-w-36 max-w-[22rem] break-words"
                    } ${c.primary ? "font-semibold" : ""} ${c.className ?? ""}`}
                  >
                    {c.cell(row)}
                  </AdminTableTd>
                ))}
                {actions ? (
                  <AdminTableTd className="whitespace-nowrap">
                    <div className="flex gap-2">{actions(row)}</div>
                  </AdminTableTd>
                ) : null}
              </AdminTableRow>
            ))}
          </AdminTableBody>
        </AdminTable>
      </div>
      <ul className="grid gap-2 md:hidden">
        {rows.map((row) => (
          <li
            key={rowKey(row)}
            data-testid={rowTestId}
            onClick={rowClick?.(row)}
            className={`rounded-[18px] bg-surface p-4 ${rowClick ? "cursor-pointer" : ""}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 break-words text-[15px] font-bold">{primary.cell(row)}</div>
              {badge ? <div className="shrink-0">{badge.cell(row)}</div> : null}
            </div>
            {rest.length > 0 ? (
              <dl className="mt-2 grid gap-1 text-sm">
                {rest.map((c) => (
                  <div key={c.key} className="flex min-w-0 items-baseline justify-between gap-3">
                    <dt className="shrink-0 text-[13px] text-muted-foreground">{c.header}</dt>
                    <dd
                      className={`min-w-0 text-end ${c.nowrap ? "whitespace-nowrap tabular-nums" : "break-words"}`}
                    >
                      {c.cell(row)}
                    </dd>
                  </div>
                ))}
              </dl>
            ) : null}
            {actions && actions(row) ? (
              <div className="mt-3 grid gap-2 [&>*]:min-h-11 [&>*]:w-full">{actions(row)}</div>
            ) : null}
          </li>
        ))}
      </ul>
    </div>
  );
}
