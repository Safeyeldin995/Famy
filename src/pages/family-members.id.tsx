import { previewPath } from "@/lib/preview/previewPath";
import { useNavigate, getRouteApi } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { PhoneFrame, ErrorState } from "@/components/famio/ui";
import { QueryError } from "@/components/famio/QueryError";
import { CustomerPageHeader } from "@/components/famio/CustomerPageHeader";
import {
  FamilyMemberForm,
  emptyFamilyMemberFormValue,
  familyMemberRowToFormValue,
  type FamilyMemberFormValue,
} from "@/components/famio/FamilyMemberForm";
import {
  useFamilyMember,
  useUpdateFamilyMember,
  type FamilyMemberInput,
} from "@/lib/db/family-members-queries";

const routeApi = getRouteApi("/family-members/$id");
export function EditFamilyMember() {
  const { id } = routeApi.useParams();
  return <EditFamilyMemberContent id={id} />;
}

export function EditFamilyMemberContent({ id }: { id: string }) {
  const { t } = useTranslation();
  const nav = useNavigate();
  const memberQ = useFamilyMember(id);
  const updateMember = useUpdateFamilyMember();
  const [value, setValue] = useState<FamilyMemberFormValue>(emptyFamilyMemberFormValue());
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (memberQ.data && !loaded) {
      setValue(familyMemberRowToFormValue(memberQ.data));
      setLoaded(true);
    }
  }, [memberQ.data, loaded]);

  const submit = async (input: FamilyMemberInput) => {
    try {
      await updateMember.mutateAsync({ id, ...input });
      toast.success(t("familyMembers.saved", "Family member saved"));
      nav({ to: previewPath("/family-members") });
    } catch {
      toast.error(t("common.somethingWentWrong"));
    }
  };

  if (memberQ.isLoading) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader title={t("common.edit")} backTo="/family-members" />
        <div className="grid flex-1 place-items-center">
          <Loader2 className="h-6 w-6 animate-spin text-brand" />
        </div>
      </PhoneFrame>
    );
  }
  if (memberQ.isError)
    return (
      <PhoneFrame wide="narrow">
        <CustomerPageHeader title={t("common.edit")} backTo="/family-members" />
        <QueryError onRetry={() => memberQ.refetch()} />
      </PhoneFrame>
    );
  if (!memberQ.data) {
    return (
      <PhoneFrame bg="bg-background" wide="narrow">
        <CustomerPageHeader title={t("common.edit")} backTo="/family-members" />
        <ErrorState title={t("familyMembers.notFound", "Family member not found")} />
      </PhoneFrame>
    );
  }

  return (
    <PhoneFrame bg="bg-background" wide="narrow">
      <CustomerPageHeader title={t("common.edit")} backTo="/family-members" />
      <div className="flex-1 px-6 pb-10 pt-4">
        <FamilyMemberForm
          value={value}
          onChange={setValue}
          onSubmit={submit}
          submitting={updateMember.isPending}
          submitLabel={t("common.save")}
          existingClinicalHealthConsentAt={memberQ.data.clinical_health_consent_at}
          originalDateOfBirth={memberQ.data.date_of_birth}
        />
      </div>
    </PhoneFrame>
  );
}
