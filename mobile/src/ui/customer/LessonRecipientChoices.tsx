import { useTranslation } from "react-i18next";
import { memberAgeTranslation } from "@shared/familyMemberAge";
import { joinUiParts } from "@shared/format/uiJoin";
import { MYSELF_LEARNER_ID } from "@shared/tutoring/studentLearnerFlow";
import { Choices } from "@/ui/Page";

type Member = { id: string; full_name: string; date_of_birth: string };

/**
 * Who a lesson is for: the account holder or any family member. A child under 12 is listed
 * too; for an online lesson the page then asks the parent to confirm they follow it.
 */
export function LessonRecipientChoices({
  value,
  onChange,
  members,
}: {
  value: string;
  onChange: (recipient: string) => void;
  members: Member[];
}) {
  const { t, i18n } = useTranslation();
  return (
    <Choices
      label={t("bookFlow.forWhomTitle")}
      value={value}
      onChange={onChange}
      options={[
        { value: MYSELF_LEARNER_ID, label: t("bookFlow.forWhomMyself") },
        ...members.map((m) => {
          const age = memberAgeTranslation(m.date_of_birth);
          return {
            value: m.id,
            label: joinUiParts([m.full_name, t(age.key, { count: age.count })], i18n.language),
          };
        }),
      ]}
    />
  );
}
