import type { ReactNode } from "react";

/** White, radius 18, no border, no shadow. `padding={false}` for lists and tables. */
export function AdminCard({
  children,
  className = "",
  padding = true,
}: {
  children: ReactNode;
  className?: string;
  padding?: boolean;
}) {
  return (
    <div
      className={`rounded-[18px] bg-surface ${padding ? "p-4 sm:p-5" : ""} ${className}`}
    >
      {children}
    </div>
  );
}
