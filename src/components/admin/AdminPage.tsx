import type { ComponentProps, ReactNode } from "react";
import { AdminPageHeader } from "./AdminPageHeader";

/**
 * Page padding and spacing. Pass `title` (with optional `status` pill and one
 * `primaryAction`) only on detail pages: the shell already titles list pages.
 */
export function AdminPage({
  title,
  status,
  primaryAction,
  children,
  className = "",
}: Partial<ComponentProps<typeof AdminPageHeader>> & {
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`space-y-4 px-4 py-5 sm:px-7 ${className}`}>
      {title ? (
        <AdminPageHeader title={title} status={status} primaryAction={primaryAction} />
      ) : null}
      {children}
    </div>
  );
}
