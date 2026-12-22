/** The pink count next to a sidebar item or a page tab. */
export function AdminNavBadge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span
      data-admin-badge=""
      className="min-w-6 shrink-0 rounded-full bg-brand px-1.5 text-center text-[13px] font-bold leading-[22px] tabular-nums text-brand-foreground"
    >
      {count > 99 ? "99+" : count.toLocaleString("en-US")}
    </span>
  );
}
