import { useState } from "react";
import { useTranslation } from "react-i18next";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerFooter,
  DrawerHeader,
  DrawerTitle,
} from "@/components/ui/drawer";
import type { AdminReviewSection } from "@/lib/db/admin-section-reviews";
import { changeRequest, type DecisionItem } from "./reviewItems";

/** Parts of an application that have no per-item decision of their own. */
const FACT_SECTIONS = [
  ["personal_details", "personalDetails"],
  ["hours_zones", "hoursZones"],
  ["babysitting_ages", "babysittingAges"],
  ["references", "references"],
] as const;

/**
 * «اطلب تعديل»: lists the rejected items with their reasons and sends them as
 * one request. With nothing rejected, the admin names the part and writes why.
 */
export function RequestChangesSheet({
  title,
  items,
  busy,
  onClose,
  onConfirm,
}: {
  title: string;
  items: DecisionItem[];
  busy: boolean;
  onClose: () => void;
  onConfirm: (section: AdminReviewSection, reason: string) => void;
}) {
  const { t } = useTranslation();
  const [note, setNote] = useState("");
  const [factSection, setFactSection] = useState<AdminReviewSection>("personal_details");
  const rejected = items.filter((item) => item.decision === "rejected");
  const request = changeRequest(items, note, t("adminReview.listSeparator"));
  return (
    <Drawer
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      dismissible={!busy}
    >
      <DrawerContent className="mx-auto max-h-[90dvh] max-w-lg">
        <div className="overflow-y-auto">
          <DrawerHeader className="text-start sm:text-start">
            <DrawerTitle>{title}</DrawerTitle>
            <DrawerDescription>{t("adminReview.requestChangesBody")}</DrawerDescription>
          </DrawerHeader>
          {rejected.length > 0 ? (
            <ul className="mx-4 mb-3 space-y-1 text-[15px]">
              {rejected.map((item) => (
                <li key={`${item.kind}-${item.name}`} className="break-words">
                  <span className="font-bold">{item.name}</span>
                  {item.reason ? `: ${item.reason}` : null}
                </li>
              ))}
            </ul>
          ) : (
            <label className="mx-4 mb-3 block text-[13px] font-semibold">
              {t("adminReview.changePart")}
              <select
                value={factSection}
                onChange={(event) => setFactSection(event.target.value as AdminReviewSection)}
                className="mt-1 block min-h-11 w-full rounded-xl border border-border bg-surface px-3 text-[15px]"
              >
                {FACT_SECTIONS.map(([section, key]) => (
                  <option key={section} value={section}>
                    {t(`adminReview.${key}`)}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="mx-4 block text-[13px] font-semibold">
            {rejected.length > 0 ? t("adminReview.noteOptional") : t("adminReview.reason")}
            <textarea
              value={note}
              rows={3}
              maxLength={500}
              onChange={(event) => setNote(event.target.value)}
              className="mt-1 w-full rounded-xl border border-border bg-surface p-3 text-[15px]"
            />
          </label>
        </div>
        <DrawerFooter className="flex-row">
          <button
            type="button"
            disabled={busy || !request.reason}
            onClick={() => onConfirm(request.section ?? factSection, request.reason)}
            className="focus-ring min-h-11 flex-1 rounded-full bg-brand px-4 text-[15px] font-bold text-brand-foreground disabled:opacity-50"
          >
            {t("adminReview.sendChangeRequest")}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="focus-ring min-h-11 flex-1 rounded-full border border-border px-4 text-[15px] font-bold disabled:opacity-50"
          >
            {t("common.cancel")}
          </button>
        </DrawerFooter>
      </DrawerContent>
    </Drawer>
  );
}
