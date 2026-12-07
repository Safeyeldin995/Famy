import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { useFamilyMember, useUpdateFamilyMember, type FamilyMemberInput } from "@/lib/queries";
import { Page, QueryState } from "@/ui/Page";
import { FamilyMemberForm } from "@/ui/FamilyMemberForm";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { space } from "@/ui/theme";
import { useToast } from "@/ui/Toast";
export default function EditMember() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const toast = useToast();
  const q = useFamilyMember(id);
  const update = useUpdateFamilyMember();
  return (
    <Page
      title={t("common.edit")}
      header={<CustomerPageHeader title={t("common.edit")} backTo="/family-members" />}
      contentStyle={{ paddingHorizontal: space.xxl, gap: space.xl }}
    >
      <QueryState query={q} empty={!q.data} emptyKey="familyMembers.notFound">
        {q.data && (
          <FamilyMemberForm
            key={id}
            initial={{
              ...(q.data as FamilyMemberInput),
              elder_conditions_text: Array.isArray(
                (q.data as { elder_conditions?: unknown }).elder_conditions,
              )
                ? ((q.data as { elder_conditions?: string[] }).elder_conditions ?? []).join("، ")
                : "",
            }}
            busy={update.isPending}
            error={update.error}
            onSave={(v) =>
              update.mutate(
                { ...v, id },
                {
                  onSuccess: () => {
                    toast.show(t("familyMembers.saved"));
                    router.replace("/family-members");
                  },
                },
              )
            }
          />
        )}
      </QueryState>
    </Page>
  );
}
