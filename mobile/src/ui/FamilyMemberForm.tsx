import { FamilyMemberAgeField } from "./customer/FamilyMemberAgeField";
import { useSchoolTutoringLive } from "@/lib/useSchoolTutoringLive";
import { memberToday, memberAgeFromDate, memberMaxYears } from "@shared/familyMemberAge";
import { useEffect, useState } from "react";
import { clearFormDraft, isFormDirty, readFormDraft, saveFormDraft } from "@shared/formDraft";
import { Pressable, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useTeachingCurricula, useTeachingLevels, type FamilyMemberInput } from "@/lib/queries";
import {
  emptyMember,
  validMember,
  memberInput,
  hasFamilyMemberClinicalHealthData,
  memberInvalidReason,
  relationships,
  ELDER_MOBILITY,
} from "@/lib/familyForm";
import { localized } from "@/lib/presentation";
import { Field, Choices, QueryState, ActionError, ui } from "./Page";
import { Text } from "./Text";
import { Button } from "./Button";
import { colors, selectionControl, space } from "./theme";
import { BottomSheetSelect } from "./provider/BottomSheetSelect";

export function FamilyMemberForm({
  initial,
  onSave,
  busy,
  error,
  draftKey,
  onDirtyChange,
}: {
  initial?: FamilyMemberInput;
  onSave: (value: FamilyMemberInput) => void;
  busy: boolean;
  error: unknown;
  /** New members only: keep what is typed until it is saved (the caller clears it on success). */
  draftKey?: string;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const { t, i18n } = useTranslation();
  const [restored] = useState(() =>
    !initial && draftKey ? readFormDraft<FamilyMemberInput>(draftKey) : null,
  );
  const start = initial ?? restored;
  const existingClinicalHealthConsentAt = (
    start as { clinical_health_consent_at?: string | null } | undefined
  )?.clinical_health_consent_at;
  const [value, setValue] = useState(() => start ?? emptyMember());
  const [consent, setConsent] = useState(false);
  const [touched, setTouched] = useState(false);
  const [showMore, setShowMore] = useState(() =>
    [
      start?.phone,
      start?.allergies,
      start?.medical_notes,
      start?.access_notes,
      start?.emergency_contact_name,
      start?.emergency_contact_phone,
      start?.elder_mobility,
      start?.medications,
      start?.doctor_name,
      start?.doctor_phone,
      start?.elder_conditions_text,
    ].some((v) => !!String(v ?? "").trim()),
  );
  const dirty = isFormDirty(value, initial ?? emptyMember());
  useEffect(() => {
    if (draftKey && !initial) saveFormDraft(draftKey, value, emptyMember());
  }, [draftKey, initial, value]);
  useEffect(() => {
    onDirtyChange?.(dirty);
  }, [dirty, onDirtyChange]);
  const curricula = useTeachingCurricula();
  const levels = useTeachingLevels();
  // School details only while school tutoring is on; a saved system and grade stay as they are.
  const schoolLive = useSchoolTutoringLive();
  const set = <K extends keyof FamilyMemberInput>(key: K, next: FamilyMemberInput[K]) =>
    setValue((v) => {
      const age = memberAgeFromDate(v.date_of_birth);
      return {
        ...v,
        [key]: next,
        ...(key === "relationship" && age && age.years > memberMaxYears(String(next))
          ? { date_of_birth: "" }
          : {}),
      };
    });
  const today = memberToday();
  // Source: src/lib/tutoring/teachingLevelFilters.ts - British secondary levels only.
  const curriculum = curricula.data?.find((c) => c.id === value.education_curriculum_id);
  const filteredLevels = (levels.data ?? []).filter(
    (l) => curriculum?.code !== "british" || ["g10", "g11", "g12"].includes(l.code),
  );
  const valid = validMember(value, consent, today, existingClinicalHealthConsentAt);
  const invalidReason = memberInvalidReason(value, consent, today, existingClinicalHealthConsentAt);
  const optionalFields = [
    ["phone", "phone"],
    ["allergies", "allergies"],
    ["medical_notes", "medicalNotes"],
    ["access_notes", "accessNotes"],
  ] as const;
  return (
    <>
      {restored && dirty && draftKey ? (
        <View
          style={{
            flexDirection: "row",
            alignItems: "center",
            justifyContent: "space-between",
            gap: space.sm,
            backgroundColor: colors.surface2,
            borderRadius: 16,
            paddingHorizontal: space.lg,
          }}
        >
          <Text size="sm" style={{ flexShrink: 1 }}>
            {t("familyMembers.draftRestored")}
          </Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("familyMembers.draftDiscard")}
            onPress={() => {
              clearFormDraft(draftKey);
              setValue(emptyMember());
            }}
            style={{ minHeight: 44, justifyContent: "center" }}
          >
            <Text size="sm" weight="bold" tone="brand">
              {t("familyMembers.draftDiscard")}
            </Text>
          </Pressable>
        </View>
      ) : null}
      <Field
        label={t("familyMembers.fullName")}
        placeholder={t("familyMembers.fullNamePlaceholder")}
        value={value.full_name}
        onChangeText={(v) => set("full_name", v)}
        testID="family-member-name"
      />
      <FamilyChoiceGrid
        label={t("familyMembers.relationship")}
        columns={4}
        value={value.relationship}
        onChange={(v) => set("relationship", v as FamilyMemberInput["relationship"])}
        options={relationships
          // The combined "grandparent" choice is kept only for members saved with it earlier.
          .filter((v) => v !== "grandparent" || value.relationship === "grandparent")
          .map((v) => ({
            value: v,
            label: t(`familyMembers.relationships.${v}`),
          }))}
      />
      {value.relationship === "other" && (
        <Field
          label={t("familyMembers.relationshipOtherPlaceholder")}
          value={value.relationship_other ?? ""}
          onChangeText={(v) => set("relationship_other", v)}
        />
      )}
      <FamilyMemberAgeField
        relationship={value.relationship}
        value={value.date_of_birth}
        onChange={(v) => set("date_of_birth", v)}
      />
      <FamilyChoiceGrid
        label={t("familyMembers.gender")}
        value={value.gender ?? ""}
        onChange={(v) =>
          set("gender", (v === value.gender ? null : v) as FamilyMemberInput["gender"])
        }
        columns={2}
        options={[
          ...["male", "female"].map((v) => ({
            value: v,
            label: t(`familyMembers.genders.${v}`),
          })),
        ]}
      />
      {schoolLive ? (
        <View
          style={{
            backgroundColor: colors.surface2,
            borderRadius: 16,
            padding: space.lg,
            gap: space.md,
          }}
        >
          <Text size="xs" weight="bold" tone="muted">
            {t("studentEducation.sectionTitle")}
          </Text>
          <QueryState query={curricula} empty={!curricula.data?.length}>
            <BottomSheetSelect
              label={t("studentEducation.curriculum")}
              value={value.education_curriculum_id ?? ""}
              onChange={(v) =>
                setValue((current) => ({
                  ...current,
                  education_curriculum_id: v || null,
                  education_level_id: null,
                }))
              }
              options={[
                { value: "", label: t("studentEducation.optionalNone") },
                ...(curricula.data ?? []).map((r) => ({
                  value: r.id,
                  label: localized(r, i18n.language),
                })),
              ]}
            />
          </QueryState>
          <QueryState query={levels} empty={!levels.data?.length}>
            <BottomSheetSelect
              label={t("studentEducation.grade")}
              value={value.education_level_id ?? ""}
              onChange={(v) => set("education_level_id", v || null)}
              options={[
                { value: "", label: t("studentEducation.optionalNone") },
                ...(value.education_curriculum_id ? filteredLevels : []).map((r) => ({
                  value: r.id,
                  label: localized(r, i18n.language),
                })),
              ]}
            />
          </QueryState>
        </View>
      ) : null}
      {/* Health, access and emergency details are optional: keep the first screen short (issue 800). */}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t(showMore ? "familyMembers.lessDetails" : "familyMembers.moreDetails")}
        accessibilityState={{ expanded: showMore }}
        onPress={() => setShowMore((v) => !v)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Text weight="bold" tone="brand">
          {t(showMore ? "familyMembers.lessDetails" : "familyMembers.moreDetails")}
        </Text>
      </Pressable>
      {showMore ? (
        <>
          {optionalFields.map(([key, label]) => (
            <Field
              key={key}
              label={t(`familyMembers.${label}`)}
              placeholder={t(`familyMembers.${label}Placeholder`)}
              value={value[key] ?? ""}
              onChangeText={(v) => set(key, v)}
              ltr={key.includes("phone")}
              keyboardType={key.includes("phone") ? "phone-pad" : "default"}
              multiline={["allergies", "medical_notes", "access_notes"].includes(key)}
            />
          ))}
          {hasFamilyMemberClinicalHealthData(value) && !existingClinicalHealthConsentAt && (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={t("familyMembers.healthConsent")}
              accessibilityState={{ checked: consent }}
              onPress={() => setConsent((v) => !v)}
              style={[
                ui.card,
                { minHeight: 44 },
                consent ? selectionControl.selected : null,
              ]}
            >
              <Text weight="bold">
                {t(consent ? "mobile.consentGiven" : "mobile.consentNeeded")}
              </Text>
              <Text>{t("familyMembers.healthConsent")}</Text>
            </Pressable>
          )}
          <View
            style={{
              backgroundColor: colors.surface2,
              borderRadius: 16,
              padding: space.lg,
              gap: space.md,
            }}
          >
            <Text size="xs" weight="bold" tone="muted">
              {t("familyMembers.elderSection")}
            </Text>
            <FamilyChoiceGrid
              label={t("familyMembers.elderMobility")}
              value={value.elder_mobility ?? ""}
              columns={2}
              onChange={(v) =>
                set(
                  "elder_mobility",
                  (v === value.elder_mobility ? null : v) as FamilyMemberInput["elder_mobility"],
                )
              }
              options={[
                { value: "", label: t("studentEducation.optionalNone") },
                ...ELDER_MOBILITY.map((code) => ({
                  value: code,
                  label: t(`familyMembers.elderMobilityLevels.${code}`),
                })),
              ]}
            />
            <Field
              label={t("familyMembers.elderConditions")}
              placeholder={t("familyMembers.elderConditionsPlaceholder")}
              value={value.elder_conditions_text ?? ""}
              multiline
              onChangeText={(v) => set("elder_conditions_text", v)}
            />
            <Field
              label={t("familyMembers.medications")}
              placeholder={t("familyMembers.medicationsPlaceholder")}
              value={value.medications ?? ""}
              multiline
              onChangeText={(v) => set("medications", v)}
            />
            <Field
              label={t("familyMembers.doctorName")}
              value={value.doctor_name ?? ""}
              onChangeText={(v) => set("doctor_name", v)}
            />
            <Field
              label={t("familyMembers.doctorPhone")}
              value={value.doctor_phone ?? ""}
              keyboardType="phone-pad"
              ltr
              onChangeText={(v) => set("doctor_phone", v)}
            />
          </View>
          <View
            style={{
              backgroundColor: colors.surface2,
              borderRadius: 16,
              padding: space.lg,
              gap: space.md,
            }}
          >
            <Text size="xs" weight="bold" tone="muted">
              {t("familyMembers.emergencyContact")} ({t("familyMembers.optional")})
            </Text>
            <Field
              label={t("familyMembers.emergencyContactName")}
              placeholder={t("familyMembers.emergencyContactNamePlaceholder")}
              value={value.emergency_contact_name ?? ""}
              onChangeText={(v) => set("emergency_contact_name", v)}
            />
            <Field
              label={t("familyMembers.emergencyContactPhone")}
              placeholder={t("familyMembers.phonePlaceholder")}
              value={value.emergency_contact_phone ?? ""}
              onChangeText={(v) => set("emergency_contact_phone", v)}
              keyboardType="phone-pad"
              ltr
            />
          </View>
        </>
      ) : null}
      {touched && !valid && (
        <Text tone="danger" accessibilityLiveRegion="polite" testID="family-member-invalid">
          {t(
            invalidReason ? `mobile.memberInvalidReason.${invalidReason}` : "mobile.memberInvalid",
          )}
        </Text>
      )}
      <ActionError error={error} />
      <Button
        label={t("common.save")}
        loading={busy}
        testID="family-member-save"
        onPress={() => {
          setTouched(true);
          if (valid) onSave(memberInput(value, consent, existingClinicalHealthConsentAt, initial?.date_of_birth));
        }}
      />
    </>
  );
}

function FamilyChoiceGrid({
  label,
  value,
  options,
  columns,
  onChange,
}: {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  columns: number;
  onChange: (value: string) => void;
}) {
  return (
    <View style={{ gap: space.sm }}>
      <Text size="xs" weight="bold" tone="muted">
        {label}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
        {options.map((option) => (
          <Pressable
            key={option.value}
            accessibilityRole="button"
            accessibilityLabel={option.label}
            accessibilityState={{ selected: value === option.value }}
            onPress={() => onChange(option.value)}
            style={{
              width: columns === 4 ? "23%" : "48%",
              flexGrow: 1,
              minHeight: 44,
              paddingVertical: space.md,
              borderRadius: 16,
              ...(value === option.value ? selectionControl.selected : { backgroundColor: colors.surface2 }),
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Text
              size="xs"
              weight="bold"
              tone={value === option.value ? "brand" : "muted"}
            >
              {option.label}
            </Text>
          </Pressable>
        ))}
      </View>
    </View>
  );
}
