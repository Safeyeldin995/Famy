import { useState } from "react";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useCreateSupportTicket } from "@/lib/caseQueries";
import { isCaseDescriptionValid } from "@/lib/customerCasesPure";
import {
  GENERAL_TICKET_CATEGORIES,
  generalTicketErrorKey,
  supportTicketNumber,
  type GeneralTicketCategory,
} from "@/lib/support/generalTicket";
import { Button } from "./Button";
import { Field, ui } from "./Page";
import { Text } from "./Text";
import { colors, radius, space } from "./theme";

/** State for «الإبلاغ عن مشكلة» without a booking. Shared by the fields (scrollable) and the actions (footer). */
export function useGeneralProblemForm() {
  const { t } = useTranslation();
  const create = useCreateSupportTicket();
  const [category, setCategory] = useState<GeneralTicketCategory>("app_issue");
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [ticketNumber, setTicketNumber] = useState<string | null>(null);

  const send = async () => {
    setError(null);
    try {
      const id = await create.mutateAsync({
        bookingId: null,
        category,
        subject: t(`helpC.reportCategories.${category}`),
        description: text.trim(),
      });
      setTicketNumber(supportTicketNumber(id));
    } catch (e) {
      setError(t(generalTicketErrorKey(e)));
    }
  };

  return {
    category,
    setCategory,
    text,
    setText,
    error,
    ticketNumber,
    sending: create.isPending,
    canSend: isCaseDescriptionValid(text),
    send,
  };
}

export type GeneralProblemFormState = ReturnType<typeof useGeneralProblemForm>;

/** Scrollable part of the report form: category, details and status. Goes in the page children. */
export function GeneralProblemFields({ form }: { form: GeneralProblemFormState }) {
  const { t } = useTranslation();
  const { category, setCategory, text, setText, error, ticketNumber } = form;
  return (
    <View testID="help-general-report" style={[ui.card, { gap: space.md }]}>
      <Text weight="bold">{t("helpC.reportIssue")}</Text>
      {ticketNumber ? (
        <Text accessibilityLiveRegion="polite" testID="help-general-report-sent">
          {t("helpC.reportSent", { number: ticketNumber })}
        </Text>
      ) : (
        <>
          <Text size="sm" tone="muted">
            {t("helpC.reportHint")}
          </Text>
          <Text weight="bold">{t("helpC.reportCategoryLabel")}</Text>
          <View accessibilityRole="radiogroup" style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {GENERAL_TICKET_CATEGORIES.map((c) => {
              const selected = c === category;
              return (
                <Pressable
                  key={c}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={t(`helpC.reportCategories.${c}`)}
                  onPress={() => setCategory(c)}
                  style={{
                    minHeight: 44,
                    justifyContent: "center",
                    paddingHorizontal: space.md,
                    borderRadius: radius.pill,
                    borderWidth: 1,
                    borderColor: selected ? colors.ink : colors.border,
                    backgroundColor: selected ? colors.surface2 : colors.surface,
                  }}
                >
                  <Text size="sm" weight={selected ? "bold" : undefined}>
                    {t(`helpC.reportCategories.${c}`)}
                  </Text>
                </Pressable>
              );
            })}
          </View>
          <Field label={t("helpC.reportDetails")} value={text} onChangeText={setText} multiline />
          {text.length > 0 && !isCaseDescriptionValid(text) ? (
            <Text size="xs" tone="muted">
              {t("helpC.reportMinLength")}
            </Text>
          ) : null}
          {error ? <Text tone="danger">{error}</Text> : null}
        </>
      )}
    </View>
  );
}

/** Fixed footer part of the report form: send (until sent) and close. */
export function GeneralProblemActions({
  form,
  onClose,
}: {
  form: GeneralProblemFormState;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  return (
    <View style={{ gap: space.md }}>
      {form.ticketNumber ? null : (
        <Button
          label={t("helpC.reportSend")}
          disabled={!form.canSend || form.sending}
          loading={form.sending}
          onPress={() => void form.send()}
        />
      )}
      <Button variant="secondary" label={t("helpC.reportClose")} onPress={onClose} />
    </View>
  );
}
