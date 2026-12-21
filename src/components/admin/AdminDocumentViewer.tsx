import { useTranslation } from "react-i18next";
import { ExternalLink } from "lucide-react";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";

const IMAGE_PATH = /\.(png|jpe?g|webp|gif)$/i;

/**
 * Shows an ID or certificate beside the review (#779). Images show in place;
 * other files (PDF) get a normal link, which opens in a new tab on any browser.
 */
export function AdminDocumentViewer({
  viewer,
  onClose,
}: {
  viewer: { path: string; url: string | null } | null;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const isImage = viewer ? IMAGE_PATH.test(viewer.path) : false;
  return (
    <Sheet open={viewer != null} onOpenChange={(open) => (!open ? onClose() : null)}>
      <SheetContent
        side={i18n.language.startsWith("ar") ? "left" : "right"}
        className="flex w-full flex-col gap-4 overflow-y-auto sm:max-w-2xl"
      >
        <SheetHeader className="text-start sm:text-start">
          <SheetTitle>{t("adminReview.documentViewer")}</SheetTitle>
        </SheetHeader>
        {!viewer?.url ? (
          <div
            className="grid min-h-64 place-items-center rounded-xl bg-muted"
            role="status"
            aria-live="polite"
          >
            <span className="text-sm text-muted-foreground">{t("common.loading")}</span>
          </div>
        ) : isImage ? (
          <img
            src={viewer.url}
            alt={t("adminReview.documentViewer")}
            className="max-h-[70dvh] w-full rounded-xl border border-border bg-muted object-contain"
          />
        ) : (
          <p className="rounded-xl bg-muted p-4 text-sm font-semibold">
            {t("adminReview.documentNotImage")}
          </p>
        )}
        {viewer?.url ? (
          <a
            href={viewer.url}
            target="_blank"
            rel="noopener noreferrer"
            className="focus-ring inline-flex min-h-11 items-center gap-2 self-start rounded-xl border border-border px-4 text-sm font-bold text-brand-text"
          >
            <ExternalLink className="h-4 w-4" aria-hidden="true" />
            {t("adminReview.openInNewTab")}
          </a>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
