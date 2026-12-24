import { useState } from "react";
import { View } from "react-native";
import { useTranslation } from "react-i18next";
import { accountAgeAllowed, isAccountAgeError } from "@shared/account/accountAge";
import { Button } from "../Button";
import { Text } from "../Text";
import { space } from "../theme";
import { FamilyMemberAgeField } from "./FamilyMemberAgeField";

/**
 * The account owner's own age, asked once before an online lesson for themselves.
 * It is saved on the button only: the age field reports every digit, and a saved date
 * can't be changed later. Under 18 nothing is saved and the person is told what to do.
 */
export function OwnBirthDateForm({ onSave }: { onSave: (dateOfBirth: string) => Promise<void> }) {
  const { t } = useTranslation();
  const [dateOfBirth, setDateOfBirth] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const confirm = async () => {
    if (saving) return;
    setError("");
    if (!accountAgeAllowed(dateOfBirth)) {
      setError("bookFlow.errors.ONLINE_AGE_MINIMUM");
      return;
    }
    setSaving(true);
    try {
      await onSave(dateOfBirth);
    } catch (failure) {
      setError(
        isAccountAgeError(failure)
          ? "bookFlow.errors.ONLINE_AGE_MINIMUM"
          : "common.somethingWentWrong",
      );
    } finally {
      setSaving(false);
    }
  };

  return (
    <View style={{ gap: space.sm }}>
      <Text tone="muted">{t("bookFlow.onlineBirthDatePrompt")}</Text>
      <FamilyMemberAgeField
        value={dateOfBirth}
        relationship="friend"
        onChange={(next) => {
          setDateOfBirth(next);
          setError("");
        }}
      />
      {error ? <Text tone="danger">{t(error)}</Text> : null}
      <Button
        variant="secondary"
        label={t("bookFlow.saveOwnAge")}
        testID="own-birth-date-save"
        disabled={!dateOfBirth}
        loading={saving}
        onPress={() => void confirm()}
      />
    </View>
  );
}
