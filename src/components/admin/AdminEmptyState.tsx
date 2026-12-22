import { Inbox } from "lucide-react";

/** `<AdminEmptyState title body? />`: what an empty list shows. */
export function AdminEmptyState({
  title,
  body,
}: {
  title: string;
  body?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[18px] bg-surface px-6 py-12 text-center">
      <Inbox className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
      <p className="mt-3 text-[15px] font-bold text-foreground">{title}</p>
      {body ? <p className="mt-1 max-w-sm text-[13px] text-muted-foreground">{body}</p> : null}
    </div>
  );
}
