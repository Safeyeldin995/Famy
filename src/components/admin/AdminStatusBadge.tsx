import type { AdminTone } from "./statusTones";
import { adminToneClass, statusToTone } from "./statusTones";

/**
 * Status pill. Pass `tone` (ok, waiting, problem, neutral, money-due) or a raw
 * `status` string that statusTones.ts maps to a tone.
 */
export function AdminStatusBadge({
  children,
  tone,
  status,
  className = "",
}: {
  children: React.ReactNode;
  tone?: AdminTone;
  status?: string;
  className?: string;
}) {
  const resolved = tone ?? (status ? statusToTone(status) : "neutral");
  return (
    <span
      className={`inline-flex items-center whitespace-nowrap rounded-full px-3 py-0.5 text-[13px] font-bold leading-6 ${adminToneClass(resolved)} ${className}`}
    >
      {children}
    </span>
  );
}
