import { useState } from "react";
import { Modal, TextInput, View } from "react-native";
import { useTranslation } from "react-i18next";
import {
  UGC_REASONS,
  type UgcReason,
  type UgcSubjectType,
  ugcReportErrorKey,
  useReportUgc,
} from "@/lib/ugcQueries";
import { Text } from "@/ui/Text";
import { KeyboardSheetFrame } from "@/ui/KeyboardSheetFrame";
import { Button } from "@/ui/Button";
import { Choices } from "@/ui/Page";
import { colors, space } from "@/ui/theme";
import { bodyTextInputProps } from "@/ui/a11y";

type Props = {
  visible: boolean;
  subjectType: UgcSubjectType;
  conversationId?: string;
  messageId?: string;
  reviewId?: string;
  onClose: () => void;
  onSubmitted?: () => void;
};

export function UgcReportSheet({
  visible,
  subjectType,
  conversationId,
  messageId,
  reviewId,
  onClose,
  onSubmitted,
}: Props) {
  const { t } = useTranslation();
  const [reason, setReason] = useState<UgcReason>("harassment");
  const [detail, setDetail] = useState("");
  const [done, setDone] = useState(false);
  const report = useReportUgc();

  const reset = () => {
    setReason("harassment");
    setDetail("");
    setDone(false);
    report.reset();
  };

  const handleClose = () => {
    if (report.isPending) return;
    reset();
    onClose();
  };

  const handleSubmit = () => {
    report.mutate(
      {
        subjectType,
        reason,
        detail: detail.trim() || undefined,
        conversationId,
        messageId,
        reviewId,
      },
      {
        onSuccess: () => {
          setDone(true);
          onSubmitted?.();
        },
      },
    );
  };

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={handleClose}>
      {done ? (
        <KeyboardSheetFrame
          title={t("ugc.reportSubmittedTitle")}
          closeLabel={t("common.close")}
          onClose={handleClose}
          footer={<Button label={t("common.close")} onPress={handleClose} />}
        >
          <Text tone="muted">{t("ugc.reportSubmittedBody")}</Text>
        </KeyboardSheetFrame>
      ) : (
        <KeyboardSheetFrame
          title={t("ugc.reportTitle")}
          closeLabel={t("common.cancel")}
          onClose={handleClose}
          closeOnBackdropPress={false}
          footer={
            <View style={{ flexDirection: "row", gap: space.sm }}>
              <Button
                label={t("common.cancel")}
                variant="secondary"
                style={{ flex: 1 }}
                onPress={handleClose}
              />
              <Button
                label={t("ugc.reportSubmit")}
                style={{ flex: 1 }}
                disabled={report.isPending}
                onPress={handleSubmit}
              />
            </View>
          }
        >
          <Text tone="muted" size="sm">
            {t(`ugc.subject.${subjectType}`)}
          </Text>
          <Choices
            layout="chips"
            label={t("ugc.reasonLabel")}
            value={reason}
            onChange={(v) => setReason(v as UgcReason)}
            options={UGC_REASONS.map((value) => ({
              value,
              label: t(`ugc.reasons.${value}`),
            }))}
          />
          <TextInput
            testID="ugc-report-detail"
            value={detail}
            onChangeText={setDetail}
            placeholder={t("ugc.detailPlaceholder")}
            multiline
            style={{
              minHeight: 72,
              borderWidth: 1,
              borderColor: colors.border,
              borderRadius: 12,
              padding: space.md,
              textAlignVertical: "top",
            }}
            {...bodyTextInputProps()}
          />
          {report.isError ? (
            <Text tone="danger" size="sm" accessibilityRole="alert">
              {t(ugcReportErrorKey(report.error))}
            </Text>
          ) : null}
        </KeyboardSheetFrame>
      )}
    </Modal>
  );
}
