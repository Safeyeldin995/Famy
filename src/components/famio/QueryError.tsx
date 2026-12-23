import { AlertCircle, RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { ICON_STROKE } from "@/lib/icons/constants";
import { isOffline, ReadTimeoutError } from "@/lib/query/readPolicy";

type QueryErrorProps = {
  title?: string;
  body?: string;
  error?: unknown;
  onRetry: () => void;
  compact?: boolean;
};

export function QueryError({ title, body, error, onRetry, compact = false }: QueryErrorProps) {
  const { t } = useTranslation();
  const offline = isOffline();
  const heading = offline ? t("common.offlineTitle") : (title ?? t("common.errorTitle"));
  const explanation = offline ? t("common.offlineBody") : (body ?? t("common.tryAgain"));
  const detail =
    !offline && error instanceof Error && !(error instanceof ReadTimeoutError) ? error.message : null;

  if (compact) {
    return (
      <div className="rounded-[1.5rem] border border-brand/20 bg-brand/5 px-4 py-4 text-center">
        <p className="text-sm font-extrabold text-brand-text">{heading}</p>
        <p className="mx-auto mt-1 max-w-xs text-xs text-muted-foreground">{explanation}</p>
        {detail && detail !== heading && (
          <p className="mx-auto mt-1 max-w-xs break-words text-pro-12 text-muted-foreground" dir="ltr">
            {detail}
          </p>
        )}
        <button
          type="button"
          onClick={onRetry}
          className="focus-ring tap-scale mt-3 inline-flex items-center gap-1.5 rounded-full bg-brand px-4 py-2.5 text-xs font-extrabold text-brand-foreground"
        >
          <RefreshCw className="h-3.5 w-3.5" strokeWidth={ICON_STROKE} />
          {t("common.retry")}
        </button>
      </div>
    );
  }

  return (
    <div className="py-12 text-center animate-rise">
      <div className="mx-auto grid h-20 w-20 place-items-center rounded-[1.75rem] bg-brand/10 text-brand-text">
        <AlertCircle className="h-9 w-9" strokeWidth={ICON_STROKE} aria-hidden="true" />
      </div>
      <div className="mt-4 text-lg font-extrabold tracking-tight text-foreground">{heading}</div>
      <p className="mx-auto mt-1.5 max-w-xs text-sm font-medium text-muted-foreground">{explanation}</p>
      {detail && detail !== heading && (
        <p className="mx-auto mt-1 max-w-xs break-words text-pro-12 text-muted-foreground" dir="ltr">
          {detail}
        </p>
      )}
      <div className="mt-5 flex justify-center">
        <button
          type="button"
          onClick={onRetry}
          className="focus-ring tap-scale inline-flex items-center gap-1.5 rounded-full bg-brand px-5 py-3 text-sm font-extrabold text-brand-foreground"
        >
          <RefreshCw className="h-4 w-4" strokeWidth={ICON_STROKE} />
          {t("common.retry")}
        </button>
      </div>
    </div>
  );
}
