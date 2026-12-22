export const ADMIN_FILTER_PILLS_MAX = 5;

export type AdminFilterOption<T extends string> = { value: T; label: string; count?: number };

/** At most five filters, each with an optional count; the active one is pink. */
export function AdminFilterPills<T extends string>({
  value,
  options,
  onChange,
  className = "",
}: {
  value: T;
  options: AdminFilterOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}) {
  if (options.length > ADMIN_FILTER_PILLS_MAX) {
    console.error(`AdminFilterPills takes at most ${ADMIN_FILTER_PILLS_MAX} options`);
  }
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            aria-pressed={active}
            className={`focus-ring inline-flex min-h-11 items-center gap-2 rounded-xl px-4 py-1.5 text-sm font-bold transition-colors ${
              active
                ? "bg-brand text-brand-foreground"
                : "bg-surface text-muted-foreground hover:text-foreground"
            }`}
          >
            {opt.label}
            {opt.count !== undefined ? (
              <span className="min-w-6 rounded-full bg-[#efe9ec] px-1.5 text-[13px] font-bold tabular-nums text-foreground">
                {opt.count.toLocaleString("en-US")}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
