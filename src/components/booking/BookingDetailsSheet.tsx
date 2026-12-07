import { useEffect, useState } from "react";
import { Drawer } from "vaul";
import { X } from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  AddressForm,
  addressFormValueToInput,
  emptyAddressFormValue,
} from "@/components/famio/AddressForm";
import {
  FamilyMemberForm,
  emptyFamilyMemberFormValue,
  type FamilyMemberFormValue,
} from "@/components/famio/FamilyMemberForm";
import type { FamilyMemberInput } from "@/lib/db/family-members-queries";
import {
  FORM_DRAFT_KEYS,
  clearFormDraft,
  isFormDirty,
  readFormDraft,
  saveFormDraft,
} from "@/lib/formDraft";
import { useCreateAddress } from "@/lib/db/queries";
import { useCreateFamilyMember } from "@/lib/db/family-members-queries";
import { familyMemberErrorMessageKey } from "@/lib/db/familyMemberErrors";

/**
 * Keep the booking mounted while using the existing validated add-address/member forms.
 * Only the handle drags the sheet; once something is typed, a drag or a tap outside
 * does not close it. The member form keeps a draft until it is saved.
 */
export function BookingDetailsSheet({
  kind,
  firstAddress,
  onClose,
}: {
  kind: "address" | "member";
  firstAddress: boolean;
  onClose: () => void;
}) {
  const { t, i18n } = useTranslation();
  const [address, setAddress] = useState(emptyAddressFormValue);
  const draftKey = FORM_DRAFT_KEYS.bookingMember;
  const [member, setMember] = useState<FamilyMemberFormValue>(
    () => readFormDraft<FamilyMemberFormValue>(draftKey) ?? emptyFamilyMemberFormValue(),
  );
  const [error, setError] = useState("");
  const createAddress = useCreateAddress();
  const createMember = useCreateFamilyMember();
  const pending = createAddress.isPending || createMember.isPending;
  const dirty =
    kind === "address"
      ? isFormDirty(address, emptyAddressFormValue())
      : isFormDirty(member, emptyFamilyMemberFormValue());

  useEffect(() => {
    if (kind === "member") saveFormDraft(draftKey, member, emptyFamilyMemberFormValue());
  }, [draftKey, kind, member]);
  const save = async (memberInput?: FamilyMemberInput) => {
    setError("");
    try {
      if (kind === "address")
        await createAddress.mutateAsync({
          ...addressFormValueToInput(address),
          is_default: firstAddress || address.isDefault,
        });
      else {
        await createMember.mutateAsync(memberInput!);
        clearFormDraft(draftKey);
      }
      onClose();
    } catch (error: unknown) {
      setError(
        kind === "member"
          ? t(familyMemberErrorMessageKey(error))
          : error instanceof Error
            ? error.message
            : t("setup.saveFailed"),
      );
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
              {t(kind === "address" ? "addresses.addAddress" : "familyMembers.addMember")}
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
          <div className="max-h-[70dvh] overflow-y-auto overscroll-contain pb-6" data-vaul-no-drag>
            {error && kind === "address" ? (
              <p role="alert" className="booking-error">
                {error}
              </p>
            ) : null}
            {kind === "address" ? (
              <AddressForm
                value={address}
                onChange={setAddress}
                onSubmit={save}
                submitting={pending}
                submitLabel={t("common.save")}
              />
            ) : (
              <FamilyMemberForm
                value={member}
                error={error}
                onChange={(next) => {
                  setMember(next);
                  if (error) setError("");
                }}
                onSubmit={save}
                submitting={pending}
                submitLabel={t("common.save")}
              />
            )}
          </div>
        </Drawer.Content>
      </Drawer.Portal>
    </Drawer.Root>
  );
}
