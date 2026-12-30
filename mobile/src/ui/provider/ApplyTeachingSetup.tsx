import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { hasAnswer, readFailed } from "@shared/query/readPolicy";
import { isTutoringCategorySlug } from "@shared/tutoring/teachingCapabilities";
import { useTeachingSubjectServices } from "@/lib/provider/teachingQueries";
import { TeachingGroupsSetup } from "./TeachingGroupsSetup";
import { Text } from "@/ui/Text";
import { space } from "@/ui/theme";
import type { ApplyService } from "@/lib/provider/applyDraft";

export function ApplyTeachingSetup({
  providerId,
  services,
  onChanged,
  onUnsavedDraftChange,
}: {
  providerId: string;
  services: ApplyService[];
  onChanged?: () => void;
  onUnsavedDraftChange?: (unsaved: boolean) => void;
}) {
  const { t } = useTranslation();
  const links = useTeachingSubjectServices();
  if (readFailed(links)) {
    return <Text tone="danger">{t("providerApply.saveError")}</Text>;
  }
  if (!hasAnswer(links)) {
    return <Text>{t("providerApply.loading")}</Text>;
  }
  const linked = services.filter((s) =>
    (links.data ?? []).some((link) => link.service_id === s.id),
  );
  if (!linked.length) return null;
  return (
    <View style={{ gap: space.md }}>
      <Text weight="bold">{t("pro.serviceRequest.teachingTitle")}</Text>
      <TeachingGroupsSetup
        variant="embedded"
        providerId={providerId}
        services={linked}
        draftStorageKey={`apply-teaching-draft-${providerId}`}
        onUnsavedDraftChange={onUnsavedDraftChange}
        onSaved={() => onChanged?.()}
      />
    </View>
  );
}

/** Lesson services currently selected in the apply wizard (tutoring category with subject links). */
export function applyTeachingServiceRows(services: ApplyService[], selectedIds: string[]) {
  return services.filter(
    (s) => selectedIds.includes(s.id) && isTutoringCategorySlug(s.category?.slug),
  );
}