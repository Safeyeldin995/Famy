import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import "@/components/famio/providerApply.css";
import {
  FamilyMemberForm,
  emptyFamilyMemberFormValue,
  familyMemberFormValueToInput,
} from "@/components/famio/FamilyMemberForm";
import { useCreateFamilyMember } from "@/lib/db/family-members-queries";
import { familyMemberErrorMessageKey } from "@/lib/db/familyMemberErrors";
import {
  FORM_DRAFT_KEYS,
  clearFormDraft,
  isFormDirty,
  readFormDraft,
  saveFormDraft,
} from "@/lib/formDraft";
import type { FamilyMemberFormValue } from "@/components/famio/FamilyMemberForm";

export type CreatedChild = {
  id: string;
  education_curriculum_id: string | null;
  education_level_id: string | null;
};

/**
 * «ضيف ابن» in place: the learner picker and «أبنائي» stay mounted, and the new
 * child comes back through `onCreated` so the caller can select it. The website
 * has no /family-members pages (they redirect to the home page), so never navigate there.
 *
 * Only the handle drags the sheet, and once something is typed neither a drag nor
 * a tap outside closes it. What is typed is kept as a draft until it is saved, so
 * closing by mistake loses nothing. A failed save keeps the sheet open.
 */
export function AddChildSheet({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (member: CreatedChild) => void;
}) {
  const { t, i18n } = useTranslation();
  const draftKey = FORM_DRAFT_KEYS.addChild;
  const [restored] = useState(() => readFormDraft<FamilyMemberFormValue>(draftKey));
  const [value, setValue] = useState<FamilyMemberFormValue>(
    () => restored ?? emptyFamilyMemberFormValue(),
  );
  const [error, setError] = useState("");
  const create = useCreateFamilyMember();
  const pending = create.isPending;
  const dirty = isFormDirty(value, emptyFamilyMemberFormValue());

  useEffect(() => {
    saveFormDraft(draftKey, value, emptyFamilyMemberFormValue());
  }, [draftKey, value]);

  const save = async () => {
    setError("");
    try {
      const row = await create.mutateAsync(familyMemberFormValueToInput(value));
      clearFormDraft(draftKey);
      toast.success(t("familyMembers.saved"));
      onCreated({
        id: row.id,
        education_curriculum_id: row.education_curriculum_id ?? null,
        education_level_id: row.education_level_id ?? null,
      });
    } catch (e: unknown) {
      setError(t(familyMemberErrorMessageKey(e)));
    }
  };

  return (
    <Drawer.Root
      open
      onOpenChange={(open) => {
        if (!open && !pending && !dirty) onClose();
      }}
      dismissible={!pending && !dirty}
      handleOnly
    >
      <Drawer.Portal>
        <Drawer.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <Drawer.Content
          className="apply-ui apply-sheet"
          dir={i18n.dir()}
          aria-describedby={undefined}
        >
          <Drawer.Handle preventCycle className="apply-grab" />
          <div className="flex items-center justify-between">
            <Drawer.Title className="text-lg font-extrabold">
              {t("studentMatch.addChild")}
            </Drawer.Title>
            <button
              type="button"
              disabled={pending}
              className="apply-back"
              onClick={onClose}
              aria-label={t("providerApply.close")}
            >
              <X size={18} />
            </button>
          </div>
          <div
            className="max-h-[70dvh] overflow-y-auto overscroll-contain pb-6"
            data-vaul-no-drag
            data-testid="add-child-sheet-body"
          >
            {restored && dirty ? (
              <div className="mb-3 flex items-center justify-between gap-2 rounded-2xl bg-surface-2 px-4 py-2 text-pro-13">
                <span>{t("familyMembers.draftRestored")}</span>
                <button
                  type="button"
                  className="min-h-11 font-bold text-brand"
                  onClick={() => {
                    clearFormDraft(draftKey);
                    setValue(emptyFamilyMemberFormValue());
                  }}
                >
                  {t("familyMembers.draftDiscard")}
                </button>
              </div>
            ) : null}
            <FamilyMemberForm
              value={value}
              error={error}
              onChange={(next) => {
                setValue(next);
                if (error) setError("");
              }}
              onSubmit={() => void save()}
              submitting={pending}
              submitLabel={t("common.save")}
            />
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
