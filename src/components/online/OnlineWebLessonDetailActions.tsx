import type { ReactNode } from "react";

type Item = {
  key: string;
  label: string;
  onClick?: () => void;
  href?: string;
  tone?: "default" | "danger";
  icon: ReactNode;
};

function QuietRow({ item, className }: { item: Item; className: string }) {
  const rowClass =
    `focus-ring flex min-h-11 w-full items-center gap-3 px-3 py-2 text-pro-14 font-semibold text-foreground hover:bg-muted/50 ${className}`;
  const body = (
    <>
      <span className="text-muted-foreground" aria-hidden>
        {item.icon}
      </span>
      <span className={item.tone === "danger" ? "text-brand-text" : undefined}>{item.label}</span>
    </>
  );
  if (item.href) {
    return (
      <a href={item.href} className={rowClass}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" className={rowClass} onClick={item.onClick}>
      {body}
    </button>
  );
}

export function OnlineWebLessonQuietActions({
  items,
  ariaLabel,
}: {
  items: Item[];
  ariaLabel: string;
}) {
  if (!items.length) return null;
  return (
    <nav
      aria-label={ariaLabel}
      className="divide-y divide-[var(--site-line)] overflow-hidden rounded-2xl border border-[var(--site-line)] bg-white"
    >
      {items.map((item, index) => (
        <QuietRow
          key={item.key}
          item={item}
          className={
            items.length === 1
              ? "rounded-2xl"
              : index === 0
                ? "rounded-t-2xl"
                : index === items.length - 1
                  ? "rounded-b-2xl"
                  : "rounded-none"
          }
        />
      ))}
    </nav>
  );
}

