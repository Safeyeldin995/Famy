import { previewPath } from "@/lib/preview/previewPath";
import { useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { PhoneFrame } from "@/components/famio/ui";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import { FamilyMemberForm, emptyFamilyMemberFormValue } from "@/components/famio/FamilyMemberForm";
import { useCreateFamilyMember, type FamilyMemberInput } from "@/lib/db/family-members-queries";
import { familyMemberErrorMessageKey } from "@/lib/db/familyMemberErrors";

export function NewFamilyMember() {
  const { t } = useTranslation();
  const nav = useNavigate();
  const createMember = useCreateFamilyMember();
  const [value, setValue] = useState(emptyFamilyMemberFormValue());

  const submit = async (input: FamilyMemberInput) => {
    try {
      await createMember.mutateAsync(input);
      toast.success(t("familyMembers.saved", "Family member saved"));
      nav({ to: previewPath("/family-members") });
    } catch (e: unknown) {
      toast.error(t(familyMemberErrorMessageKey(e)));
    }
  };

  return (
    <PhoneFrame bg="bg-background" wide="narrow">
      <CustomerPageHeader
        title={t("familyMembers.addMember", "Add family member")}
        backTo="/family-members"
      />
      <div className="flex-1 px-6 pb-10 pt-4">
        <FamilyMemberForm
          value={value}
          onChange={setValue}
          onSubmit={submit}
          submitting={createMember.isPending}
          submitLabel={t("common.save")}
        />
      </div>
    </PhoneFrame>
  );
}
