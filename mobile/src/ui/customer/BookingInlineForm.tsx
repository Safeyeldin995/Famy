import { useCallback, useState } from "react";
import { Alert, Modal, View } from "react-native";
import { radius, space } from "../theme";
import { useTranslation } from "react-i18next";
import { useCreateFamilyMember } from "@/lib/queries";
import { FORM_DRAFT_KEYS, clearFormDraft } from "@shared/formDraft";
import { Page } from "../Page";
import { CustomerPageHeader } from "../CustomerPageHeader";
import { FamilyMemberForm } from "../FamilyMemberForm";
import { AddressEditor } from "./AddressEditor";

/**
 * «ضيف فرد» / «ضيف عنوان» without leaving the booking. The member form keeps a
 * draft, a failed save keeps the sheet open with the error, and closing with
 * unsaved input asks first.
 */
export function BookingInlineForm({
  kind,
  onClose,
  onSaved,
}: {
  kind: "member" | "address" | null;
  onClose: () => void;
  onSaved: (id: string) => void;
}) {
  const { t } = useTranslation();
  const createMember = useCreateFamilyMember();
  const [memberDirty, setMemberDirty] = useState(false);
  const close = useCallback(() => {
    if (kind !== "member" || !memberDirty || createMember.isPending) {
      if (!createMember.isPending) onClose();
      return;
    }
    Alert.alert(t("familyMembers.leaveTitle"), t("familyMembers.leaveBody"), [
      { text: t("familyMembers.leaveStay"), style: "cancel" },
      { text: t("familyMembers.leaveGo"), onPress: onClose },
    ]);
  }, [createMember.isPending, kind, memberDirty, onClose, t]);
  return (
    <Modal transparent visible={kind !== null} animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.4)" }}>
        <View
          accessibilityViewIsModal
          style={{
            height: "92%",
            borderTopStartRadius: radius.sheet,
            borderTopEndRadius: radius.sheet,
            overflow: "hidden",
          }}
        >
          {kind === "address" ? (
            <AddressEditor onSaved={onSaved} onClose={onClose} />
          ) : kind === "member" ? (
            <Page
              title={t("familyMembers.addMember")}
              header={<CustomerPageHeader title={t("familyMembers.addMember")} onBack={close} />}
              contentStyle={{ paddingHorizontal: space.xxl, gap: space.xl }}
            >
              <FamilyMemberForm
                busy={createMember.isPending}
                error={createMember.error}
                draftKey={FORM_DRAFT_KEYS.bookingMember}
                onDirtyChange={setMemberDirty}
                onSave={(value) =>
                  createMember.mutate(value, {
                    onSuccess: (row) => {
                      clearFormDraft(FORM_DRAFT_KEYS.bookingMember);
                      setMemberDirty(false);
                      onSaved(row.id);
                    },
                  })
                }
              />
            </Page>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}
