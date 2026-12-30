import type { ReactNode } from "react";

type Item = {
  key: string;
  label: string;
  onClick?: () => void;
  href?: string;
  tone?: "default" | "danger";
  icon: ReactNode;
};

function QuietRow({ item }: { item: Item }) {
  const className =
    "focus-ring flex min-h-11 w-full items-center gap-3 rounded-xl px-3 py-2 text-pro-14 font-semibold text-foreground hover:bg-muted/50";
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
      <a href={item.href} className={className}>
        {body}
      </a>
    );
  }
  return (
    <button type="button" className={className} onClick={item.onClick}>
      {body}
    </button>
  );
}

export function OnlineWebLessonQuietActions({ items }: { items: Item[] }) {
  if (!items.length) return null;
  return (
    <nav
      aria-label="Lesson actions"
      className="divide-y divide-[var(--site-line)] rounded-2xl border border-[var(--site-line)] bg-white"
    >
      {items.map((item) => (
        <QuietRow key={item.key} item={item} />
      ))}
    </nav>
  );
}

