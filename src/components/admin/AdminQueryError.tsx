import { RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { useTranslation } from "react-i18next";
import { captureSentryException } from "@/lib/sentry/client";
import { isOffline } from "@/lib/query/readPolicy";

type AdminQueryErrorProps = {
  message: string;
  error?: unknown;
  onRetry: () => void;
  compact?: boolean;
};

export function AdminQueryError({ message, error, onRetry, compact = false }: AdminQueryErrorProps) {
  const { t } = useTranslation();
  // Raw database or network text is for us, not the owner (#782): it goes to
  // Sentry and the page shows one plain sentence.
  useEffect(() => {
    if (error) captureSentryException(error, { surface: "admin", message });
  }, [error, message]);

  return (
    <div className={`rounded-lg border border-destructive/30 bg-destructive/5 text-destructive ${compact ? "p-2 text-xs" : "p-3 text-sm"}`}>
      <p className="font-semibold">{isOffline() ? t("common.offlineTitle") : message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="focus-ring mt-2 inline-flex items-center gap-1 rounded-lg border border-destructive/40 px-2.5 py-1 text-xs font-bold"
      >
        <RefreshCw className="h-3 w-3" />
        {t("common.retry")}
      </button>
    </div>
  );
}
