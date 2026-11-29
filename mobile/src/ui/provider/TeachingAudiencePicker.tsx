import { View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  isLearnerAudience,
  LEARNER_AUDIENCES,
  type LearnerAudience,
} from "@shared/tutoring/lessonServices";
import { Choices } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { space } from "@/ui/theme";

const LABEL: Record<LearnerAudience, string> = {
  kids: "languages.audienceKids",
  adults: "languages.audienceAdults",
  all: "languages.audienceAll",
};

/**
 * «بتدرس لمين؟» chips. `value` null = nothing chosen yet (no silent default, issue 632):
 * no chip is selected and «حدد بتدرس لمين» is shown.
 */
export function TeachingAudiencePicker({
  value,
  onChange,
  disabled,
}: {
  value: LearnerAudience | null;
  onChange: (value: LearnerAudience) => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.xs }}>
      <Choices
        label={t("languages.audienceLabel")}
        value={value ?? ""}
        options={LEARNER_AUDIENCES.map((option) => ({ value: option, label: t(LABEL[option]) }))}
        onChange={(next) => {
          if (disabled || !isLearnerAudience(next)) return;
          onChange(next);
        }}
      />
      {value == null ? (
        <Text tone="brand" size="sm" weight="bold">
          {t("languages.audienceChoose")}
        </Text>
      ) : null}
    </View>
  );
}
