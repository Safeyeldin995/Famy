import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
  DrawerFooter,
} from "@/components/ui/drawer";
import { adminControl } from "./operations";
import { adminDate } from "./adminPresentation";

export const catalogScreen =
  "space-y-4 px-4 py-5 sm:px-6 text-sm [overflow-wrap:anywhere] [&_button]:min-h-11 [&_button]:min-w-11 [&_input:not([type=checkbox])]:min-h-11 [&_select]:min-h-11 [&_summary]:min-h-11 [&_summary]:content-center [&_label]:min-w-0";

export function CatalogSheet({
  title,
  description,
  children,
  onClose,
  busy = false,
}: {
  title: string;
  description: string;
  children: ReactNode;
  onClose: () => void;
  busy?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Drawer
      open
      dismissible={!busy}
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
    >
      <DrawerContent className="mx-auto max-h-[90dvh] max-w-2xl overflow-hidden text-sm [&_button]:min-h-11 [&_input:not([type=checkbox])]:min-h-11 [&_select]:min-h-11">
        <div data-vaul-no-drag className="min-h-0 overflow-y-auto px-4 pb-6">
          <DrawerHeader className="text-start sm:text-start">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>{description}</DrawerDescription>
          </DrawerHeader>
          {children}
          <DrawerFooter>
            <button type="button" disabled={busy} className={adminControl} onClick={onClose}>
              {t("common.cancel")}
            </button>
          </DrawerFooter>
        </div>
      </DrawerContent>
    </Drawer>
  );
}

export function CatalogConfirm({
  title,
  description,
  onConfirm,
  onClose,
  busy = false,
  withNote = false,
}: {
  title: string;
  description: string;
  /** Receives the admin's optional note when `withNote` is set (kept in the audit log). */
  onConfirm: (note?: string) => void;
  onClose: () => void;
  busy?: boolean;
  withNote?: boolean;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  return (
    <CatalogSheet title={title} description={description} onClose={onClose} busy={busy}>
      {withNote ? (
        <label className="mb-3 grid gap-1.5">
          <span className="text-xs font-bold text-muted-foreground">
            {t("adminCatalog.auditNoteLabel")}
          </span>
          <textarea
            value={note}
            maxLength={500}
            rows={2}
            disabled={busy}
            onChange={(e) => setNote(e.target.value)}
            placeholder={t("adminCatalog.auditNotePlaceholder")}
            className="focus-ring rounded-xl border border-border bg-surface px-3 py-2 text-sm"
          />
        </label>
      ) : null}
      <button
        type="button"
        disabled={busy}
        onClick={() => onConfirm(withNote ? note.trim() || undefined : undefined)}
        className={`${adminControl} bg-brand text-brand-foreground`}
      >
        {busy ? t("common.saving") : t("common.confirm")}
      </button>
    </CatalogSheet>
  );
}

/** Confirmation owns no mutation; existing hooks retain all authorization and validation. */
export function ConfirmCatalogButton({
  children,
  description,
  onConfirm,
  disabled,
  className = adminControl,
  withNote = false,
}: {
  children: ReactNode;
  description: string;
  onConfirm: (note?: string) => void;
  disabled?: boolean;
  className?: string;
  /** Ask for an optional note that goes to the admin audit log with the change. */
  withNote?: boolean;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" disabled={disabled} className={className} onClick={() => setOpen(true)}>
        {children}
      </button>
      {open && (
        <CatalogConfirm
          title={t("adminCatalog.confirmTitle")}
          description={description}
          busy={disabled}
          withNote={withNote}
          onClose={() => setOpen(false)}
          onConfirm={(note) => {
            setOpen(false);
            onConfirm(note);
          }}
        />
      )}
    </>
  );
}

export function catalogName(
  row: { name_ar?: string | null; name_en?: string | null },
  language: string,
) {
  return (
    (language.startsWith("ar") ? row.name_ar : row.name_en) || row.name_ar || row.name_en || "—"
  );
}
export function catalogDate(value: string | null | undefined, language: string) {
  return adminDate(value, language, false);
}
export function catalogTime(value: string, language: string) {
  const [h, m] = value.split(":").map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return "—";
  const d = new Date(2000, 0, 1, h, m);
  return new Intl.DateTimeFormat(language.startsWith("ar") ? "ar-EG-u-nu-latn" : "en-GB", {
    hour: "numeric",
    minute: m ? "2-digit" : undefined,
    hour12: true,
  }).format(d);
}
export function packageEnd(start: string, minutes: number) {
  const [h, m] = start.split(":").map(Number);
  const total = (h * 60 + m + minutes) % 1440;
  return `${Math.floor(total / 60)
    .toString()
    .padStart(2, "0")}:${(total % 60).toString().padStart(2, "0")}`;
}
