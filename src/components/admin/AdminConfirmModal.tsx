import type { ReactNode } from "react";
import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useTranslation } from "react-i18next";
import { AdminDangerButton, AdminPrimaryButton, AdminSecondaryButton } from "./AdminButtons";

/**
 * The one admin confirmation (#778): it has an accessible name, opens with
 * focus on «رجوع», closes on Escape or a click outside unless it is saving,
 * returns focus to the button that opened it, and shows «لحظة…» while busy.
 */
export function AdminConfirmModal({
  open,
  title,
  body,
  confirmLabel,
  cancelLabel,
  destructive = false,
  busy = false,
  confirmDisabled = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  confirmDisabled?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  children?: ReactNode;
}) {
  const { t } = useTranslation();
  const ConfirmButton = destructive ? AdminDangerButton : AdminPrimaryButton;

  return (
    <DialogPrimitive.Root
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) onCancel();
      }}
    >
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/40" />
        <DialogPrimitive.Content
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-h-[90dvh] w-auto max-w-md overflow-y-auto rounded-xl border border-border/60 bg-surface p-5 shadow-lg sm:inset-x-0 sm:top-1/2 sm:bottom-auto sm:-translate-y-1/2"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            (e.currentTarget as HTMLElement)
              .querySelector<HTMLButtonElement>("[data-admin-confirm-cancel]")
              ?.focus();
          }}
          onEscapeKeyDown={(e) => {
            if (busy) e.preventDefault();
          }}
          onInteractOutside={(e) => {
            if (busy) e.preventDefault();
          }}
        >
          <DialogPrimitive.Title className="text-base font-extrabold text-foreground">
            {title}
          </DialogPrimitive.Title>
          {body ? (
            <DialogPrimitive.Description asChild>
              <div className="mt-2 text-sm font-medium text-muted-foreground">{body}</div>
            </DialogPrimitive.Description>
          ) : (
            <DialogPrimitive.Description className="sr-only">{title}</DialogPrimitive.Description>
          )}
          {children}
          <div className="mt-5 flex flex-wrap justify-end gap-2">
            <AdminSecondaryButton
              data-admin-confirm-cancel=""
              onClick={onCancel}
              disabled={busy}
              className="min-h-11"
            >
              {cancelLabel ?? t("common.back")}
            </AdminSecondaryButton>
            <ConfirmButton
              onClick={onConfirm}
              disabled={busy || confirmDisabled}
              className="min-h-11"
            >
              {busy ? t("admin.confirm.busy") : (confirmLabel ?? t("common.confirm"))}
            </ConfirmButton>
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
