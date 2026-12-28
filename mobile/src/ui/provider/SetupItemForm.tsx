import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  addPackageWorkingHours,
  extraChildPriceMax,
  hasSharedWorkingHours,
  isOvernightElderPackage,
  mergeExperiencePayload,
  mergeReferencesPayload,
  setupDateOfBirth,
  workingHoursState,
  type SetupSnapshot,
  type WorkingRule,
} from "@shared/provider/setupHelpers";
import {
  packageCrossesMidnight,
  packageDisplayEnd,
  type PackageService,
} from "@shared/pricing/servicePackages";
import { timeChoiceLabel } from "@shared/provider/scheduleDate";
import { ELDER_PROVIDER_SKILLS, elderSkillsForCareType } from "@shared/booking/elderCareDetails";
import {
  careTypeFromSnapshot,
  elderCareTermsInputValid,
  selectableElderCareCareTypes,
} from "@shared/provider/elderCareTerms";
import { useElderCareAllowCompanions } from "@/lib/settingsQueries";
import {
  buildReferencesPayload,
  isReferenceEmpty,
  type OnboardingReference,
} from "@shared/provider/onboardingReferences";
import type { PickedFile } from "@/lib/provider/documentUpload";
import { WeeklyHoursEditor } from "@/ui/provider/WeeklyHoursEditor";
import { Field, ui } from "@/ui/Page";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { proCard } from "./cards";
import { BottomSheetSelect } from "./BottomSheetSelect";
import { PhoneField } from "@/ui/PhoneField";
import { saveErrorKey } from "@/lib/provider/reviewLock";
import { colors, radius, space } from "@/ui/theme";

const GOVERNORATE_KEYS = [
  "cairo",
  "giza",
  "alexandria",
  "qalyubia",
  "sharqia",
  "dakahlia",
  "gharbia",
  "monufia",
  "beheira",
  "kafrElsheikh",
  "damietta",
  "portSaid",
  "ismailia",
  "suez",
  "northSinai",
  "southSinai",
  "fayoum",
  "beniSuef",
  "minya",
  "assiut",
  "sohag",
  "qena",
  "luxor",
  "aswan",
  "redSea",
  "newValley",
  "matrouh",
];

const emptyReference: OnboardingReference = {
  full_name: "",
  relationship: "",
  phone: "",
  notes: "",
};

export function SetupItemForm({
  item,
  snapshot,
  references,
  rules,
  services = [],
  needsBabysitting,
  needsElderCare,
  ageGroups,
  providerId,
  profileId,
  onSave,
  readOnly = false,
}: {
  item: string;
  snapshot: SetupSnapshot;
  references: OnboardingReference[];
  rules: { weekday: number; start_time: string; end_time: string }[];
  services?: PackageService[];
  needsBabysitting: boolean;
  needsElderCare: boolean;
  ageGroups: { code: string; name_ar: string; name_en: string }[];
  providerId: string;
  profileId: string;
  onSave: (edits: Record<string, unknown>) => Promise<void>;
  /** Application is SUBMITTED or UNDER_REVIEW: show the form read-only. */
  readOnly?: boolean;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [file, setFile] = useState<PickedFile | null>(null);
  const [years, setYears] = useState(String(snapshot.provider?.years_experience ?? 0));
  const [bio, setBio] = useState(
    ar ? (snapshot.provider?.bio_ar ?? "") : (snapshot.provider?.bio_en ?? ""),
  );
  const [maxChildren, setMaxChildren] = useState(snapshot.provider?.max_children_per_booking ?? 1);
  const [ages, setAges] = useState((snapshot.age_group_capabilities ?? []).map((row) => row.code));
  const [extraChildPrice, setExtraChildPrice] = useState(
    String(Number(snapshot.provider?.babysitting_extra_child_price ?? 0)),
  );
  const [specialNeeds, setSpecialNeeds] = useState(!!snapshot.provider?.special_needs_experience);
  const [careType, setCareType] = useState<"nurse" | "companion" | "">(() =>
    careTypeFromSnapshot(snapshot.provider?.care_type as string | null | undefined),
  );
  const [elderSkills, setElderSkills] = useState<string[]>(
    () => (snapshot.provider?.elder_care_skills as string[] | undefined) ?? [],
  );
  useEffect(() => {
    setCareType(careTypeFromSnapshot(snapshot.provider?.care_type as string | null | undefined));
    setElderSkills((snapshot.provider?.elder_care_skills as string[] | undefined) ?? []);
  }, [snapshot.provider?.care_type, snapshot.provider?.elder_care_skills]);
  const allowCompanionsQ = useElderCareAllowCompanions();
  const allowCompanions = allowCompanionsQ.data ?? false;
  const elderCareTypeOptions = selectableElderCareCareTypes(allowCompanions);
  useEffect(() => {
    if (!allowCompanions && careType === "companion") setCareType("");
  }, [allowCompanions, careType]);
  const [refs, setRefs] = useState([
    references[0] ?? { ...emptyReference },
    references[1] ?? { ...emptyReference },
  ]);
  const [year, month, day] = (snapshot.details?.date_of_birth ?? "").split("-");
  const [birth, setBirth] = useState({ year: year ?? "", month: month ?? "", day: day ?? "" });
  const [governorate, setGovernorate] = useState(snapshot.details?.governorate ?? "");
  const [gender, setGender] = useState(snapshot.details?.gender ?? "");
  // Elder care approval checks the provider's gender (provider_elder_care_nurse_verified).
  const genderRequired = needsElderCare;
  const [area, setArea] = useState(snapshot.details?.area ?? "");
  const [address, setAddress] = useState(snapshot.details?.full_address ?? "");
  const [editorRules, setEditorRules] = useState<WorkingRule[]>(
    rules.map((row) => ({
      ...row,
      start_time: row.start_time.slice(0, 5),
      end_time: row.end_time.slice(0, 5),
    })),
  );
  const [sameHours, setSameHours] = useState(() => hasSharedWorkingHours(rules));

  const dob = setupDateOfBirth(birth.year, birth.month, birth.day);
  const governorateOptions = GOVERNORATE_KEYS.map((key) => ({
    value: t(`providerSetup.governorates.${key}`, { lng: "ar" }),
    label: t(`providerSetup.governorates.${key}`),
  }));
  const currentYear = new Date().getFullYear();
  const yearOptions = Array.from({ length: 83 }, (_, index) =>
    String(currentYear - 18 - index),
  ).map((value) => ({ value, label: value }));
  const monthOptions = Array.from({ length: 12 }, (_, index) => String(index + 1)).map((value) => ({
    value,
    label: value,
  }));
  const dayOptions = Array.from({ length: 31 }, (_, index) => String(index + 1)).map((value) => ({
    value,
    label: value,
  }));
  const childrenOptions = Array.from({ length: 6 }, (_, index) => String(index + 1)).map(
    (value) => ({ value, label: value }),
  );
  const relationshipOptions = ["former_client", "colleague", "neighbor", "friend", "relative"].map(
    (key) => ({
      value: t(`providerSetup.relationships.${key}`, { lng: "ar" }),
      label: t(`providerSetup.relationships.${key}`),
    }),
  );

  const pickPhoto = async () => {
    setError("");
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ["images"],
        quality: 0.85,
      });
      if (!result.canceled && result.assets[0]) {
        const a = result.assets[0];
        setFile({
          uri: a.uri,
          mimeType: a.mimeType ?? "image/jpeg",
          fileName: a.fileName,
          fileSize: a.fileSize,
        });
      }
    } catch {
      setError(t("common.somethingWentWrong"));
    }
  };

  const save = async () => {
    if (readOnly) return;
    setBusy(true);
    setError("");
    try {
      if (item === "photo") {
        if (file) {
          await onSave({ profilePhoto: file });
        } else if (snapshot.profile?.avatar_url) {
          router.back();
        } else {
          setError(t("providerSetup.missing.photo"));
        }
        return;
      }
      if (item === "about") {
        // Experience is optional (PO, December 2026); only an out-of-range value is invalid.
        if (years !== "" && (Number(years) < 0 || Number(years) > 40)) {
          setError(t("providerSetup.missing.about"));
          return;
        }
        await onSave({
          experience: { years_experience: Number(years), [ar ? "bio_ar" : "bio_en"]: bio },
        });
        return;
      }
      if (item === "elder-care") {
        if (!elderCareTermsInputValid(careType, { allowCompanions })) {
          setError(t("providerSetup.missing.elderCare"));
          return;
        }
        await onSave({
          elderCareTerms: {
            care_type: careType,
            skills: elderSkillsForCareType(elderSkills, careType),
          },
        });
        return;
      }
      if (item === "babysitting") {
        if (!ages.length || maxChildren < 1 || maxChildren > 6) {
          setError(t("providerSetup.missing.babysitting"));
          return;
        }
        const extra = Number(extraChildPrice || "0");
        const extraMax = extraChildPriceMax(snapshot);
        if (!Number.isFinite(extra) || extra < 0 || extra > extraMax) {
          setError(t("providerSetup.extraChildPriceInvalid", { max: extraMax }));
          return;
        }
        await onSave({
          experience: {
            max_children_per_booking: maxChildren,
            age_group_capabilities: ages.map((code) => ({
              code,
              years_experience: null,
              note: null,
            })),
          },
          babysittingTerms: {
            extra_child_price: extra,
            special_needs_experience: specialNeeds,
          },
        });
        return;
      }
      if (item === "reference") {
        const payload = buildReferencesPayload(refs[0], refs[1]);
        if (!payload.ok) {
          setError(t("providerSetup.missing.reference"));
          return;
        }
        await onSave({ references: payload.references });
        return;
      }
      if (item === "personal") {
        if (
          !dob ||
          !governorate.trim() ||
          !area.trim() ||
          !address.trim() ||
          (genderRequired && gender !== "male" && gender !== "female")
        ) {
          setError(t("providerSetup.missing.personal"));
          return;
        }
        await onSave({
          personal: {
            date_of_birth: dob,
            governorate,
            area,
            full_address: address,
            ...(gender ? { gender } : {}),
          },
        });
        return;
      }
      if (item === "hours") {
        await onSave({
          rules: editorRules.map((r) => ({
            weekday: r.weekday,
            start_time: `${r.start_time.slice(0, 5)}:00`,
            end_time: `${r.end_time.slice(0, 5)}:00`,
          })),
        });
      }
    } catch (e) {
      setError(t(saveErrorKey(e)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View style={{ gap: space.lg }} pointerEvents={readOnly ? "none" : "auto"}>
      {readOnly ? <ReviewLockBanner /> : null}
      <Text tone="muted">{t(`providerSetup.hints.${item}`)}</Text>
      {item === "photo" && (
        <>
          <Button
            variant="secondary"
            label={t("providerApply.capture")}
            onPress={() => void pickPhoto()}
          />
        </>
      )}
      {item === "about" && (
        <>
          <Field
            label={t("providerSetup.years")}
            value={years}
            keyboardType="number-pad"
            onChangeText={(v) => setYears(v.replace(/\D/g, ""))}
          />
          <Field
            label={`${t("providerApply.about")} (${t("providerApply.optionalBadge")})`}
            value={bio}
            multiline
            onChangeText={setBio}
          />
          <Text weight="bold">{t("providerSetup.phrases")}</Text>
          <View style={ui.wrap}>
            {[0, 1, 2, 3, 4].map((index) => {
              const phrase = t(`providerSetup.bioPhrases.p${index}`);
              return (
                <Pressable
                  key={index}
                  accessibilityRole="button"
                  accessibilityLabel={phrase}
                  onPress={() =>
                    setBio((value) => [value.trim(), phrase].filter(Boolean).join(" "))
                  }
                  style={[ui.choice, { minHeight: 44, justifyContent: "center" }]}
                >
                  <Text weight="bold">{phrase}</Text>
                </Pressable>
              );
            })}
          </View>
        </>
      )}
      {item === "babysitting" && needsBabysitting && (
        <>
          <BottomSheetSelect
            label={t("providerSetup.maxChildren")}
            value={String(maxChildren)}
            options={childrenOptions}
            onChange={(value) => setMaxChildren(Number(value))}
          />
          <Field
            label={t("providerSetup.extraChildPrice")}
            value={extraChildPrice}
            keyboardType="number-pad"
            maxLength={4}
            onChangeText={(v) => setExtraChildPrice(v.replace(/\D/g, ""))}
          />
          <Text size="sm" tone="muted">
            {t("providerSetup.extraChildPriceHint")}
          </Text>
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: specialNeeds }}
            accessibilityLabel={t("providerSetup.specialNeedsExperience")}
            onPress={() => setSpecialNeeds((v) => !v)}
            style={[
              ui.choice,
              { minHeight: 48, flexDirection: "row", gap: space.sm, alignItems: "center" },
            ]}
          >
            <Text size="lg">{specialNeeds ? "☑" : "☐"}</Text>
            <Text weight="bold" style={{ flexShrink: 1 }}>
              {t("providerSetup.specialNeedsExperience")}
            </Text>
          </Pressable>
          <Text weight="bold">{t("providerSetup.ages")}</Text>
          <View style={ui.wrap}>
            {ageGroups.map((g) => {
              const selected = ages.includes(g.code);
              return (
                <Button
                  key={g.code}
                  variant={selected ? "primary" : "secondary"}
                  label={i18n.language === "ar" ? g.name_ar : g.name_en}
                  onPress={() =>
                    setAges((rows) =>
                      selected ? rows.filter((c) => c !== g.code) : [...rows, g.code],
                    )
                  }
                />
              );
            })}
          </View>
        </>
      )}
      {item === "elder-care" && needsElderCare && (
        <>
          <Text weight="bold">{t("providerSetup.elderCareType")}</Text>
          <View style={ui.wrap}>
            {elderCareTypeOptions.map((type) => (
              <Button
                key={type}
                variant={careType === type ? "primary" : "secondary"}
                label={t(`providerSetup.elderCareTypes.${type}`)}
                onPress={() => setCareType(type)}
              />
            ))}
          </View>
          {careType === "companion" ? (
            <Text size="sm" tone="muted">
              {t("providerApply.wizard.careCompanionNoVisit")}
            </Text>
          ) : null}
          <Text weight="bold">{t("providerSetup.elderCareSkills")}</Text>
          <Text size="sm" tone="muted">
            {t("providerSetup.elderCareSkillsHint")}
          </Text>
          <View style={ui.wrap}>
            {elderSkillsForCareType(ELDER_PROVIDER_SKILLS, careType).map((skill) => {
              const selected = elderSkills.includes(skill);
              return (
                <Button
                  key={skill}
                  variant={selected ? "primary" : "secondary"}
                  label={t(`elderCareBooking.skills.${skill}`)}
                  onPress={() =>
                    setElderSkills((rows) =>
                      selected ? rows.filter((s) => s !== skill) : [...rows, skill],
                    )
                  }
                />
              );
            })}
          </View>
        </>
      )}
      {item === "reference" && (
        <>
          {[0, 1].map((index) =>
            index === 1 && isReferenceEmpty(refs[1]) && isReferenceEmpty(refs[0]) ? null : (
              <View key={index} style={proCard.card}>
                <Field
                  label={t("pro.onboardingWizard.refName")}
                  value={refs[index].full_name}
                  onChangeText={(full_name) =>
                    setRefs((rows) =>
                      rows.map((row, i) => (i === index ? { ...row, full_name } : row)),
                    )
                  }
                />
                <PhoneField
                  label={t("pro.onboardingWizard.refPhone")}
                  value={refs[index].phone}
                  onChangeText={(phone) =>
                    setRefs((rows) => rows.map((row, i) => (i === index ? { ...row, phone } : row)))
                  }
                />
                <BottomSheetSelect
                  label={t("pro.onboardingWizard.refRelationship")}
                  value={refs[index].relationship}
                  options={[
                    ...relationshipOptions,
                    ...(refs[index].relationship &&
                    !relationshipOptions.some((option) => option.value === refs[index].relationship)
                      ? [{ value: refs[index].relationship, label: refs[index].relationship }]
                      : []),
                  ]}
                  onChange={(relationship) =>
                    setRefs((rows) =>
                      rows.map((row, i) => (i === index ? { ...row, relationship } : row)),
                    )
                  }
                />
              </View>
            ),
          )}
        </>
      )}
      {item === "personal" && (
        <>
          <View style={{ flexDirection: "row", gap: space.sm }}>
            <BottomSheetSelect
              label={t("providerSetup.year")}
              value={birth.year}
              options={yearOptions}
              onChange={(year) => setBirth((b) => ({ ...b, year }))}
            />
            <BottomSheetSelect
              label={t("providerSetup.month")}
              value={String(Number(birth.month) || "")}
              options={monthOptions}
              onChange={(month) => setBirth((b) => ({ ...b, month }))}
            />
            <BottomSheetSelect
              label={t("providerSetup.day")}
              value={String(Number(birth.day) || "")}
              options={dayOptions}
              onChange={(day) => setBirth((b) => ({ ...b, day }))}
            />
          </View>
          <BottomSheetSelect
            label={t("pro.onboardingWizard.gender")}
            value={gender}
            onChange={setGender}
            options={[
              { value: "female", label: t("pro.onboardingWizard.female") },
              { value: "male", label: t("pro.onboardingWizard.male") },
            ]}
          />
          <BottomSheetSelect
            label={t("pro.onboardingWizard.governorate")}
            value={governorate}
            onChange={setGovernorate}
            options={governorateOptions}
          />
          <Field label={t("pro.onboardingWizard.area")} value={area} onChangeText={setArea} />
          <Field
            label={t("pro.onboardingWizard.address")}
            value={address}
            multiline
            onChangeText={setAddress}
          />
        </>
      )}
      {item === "hours" &&
        workingHoursState(editorRules, services).missingPackages.map((service, index) => (
          <View
            key={index}
            accessibilityRole="alert"
            style={{
              backgroundColor: colors.warningTint,
              borderRadius: radius.card,
              padding: space.md,
              gap: space.sm,
            }}
          >
            <Text size="sm">
              {service.fixed_start_time?.slice(0, 5) === "18:00" && service.duration_min === 360
                ? t("providerHoursFix.nightConflict")
                : t("providerHoursFix.packageConflict", {
                    start: timeChoiceLabel(service.fixed_start_time!, i18n.language),
                    end: timeChoiceLabel(packageDisplayEnd(service), i18n.language),
                  })}
            </Text>
            {isOvernightElderPackage(service) ? (
              <Text size="sm">{t("providerHoursFix.overnightElderNote")}</Text>
            ) : null}
            <Button
              variant="secondary"
              label={t(
                service.fixed_start_time?.slice(0, 5) === "18:00"
                  ? "providerHoursFix.addNight"
                  : "providerHoursFix.addPackage",
              )}
              disabled={
                readOnly ||
                !editorRules.length ||
                (packageCrossesMidnight(service) && !isOvernightElderPackage(service))
              }
              onPress={() => {
                setEditorRules(addPackageWorkingHours(editorRules, service));
                setSameHours(false);
              }}
            />
            {!editorRules.length ? <Text size="sm">{t("providerHoursFix.chooseDays")}</Text> : null}
          </View>
        ))}
      {item === "hours" && (
        <WeeklyHoursEditor
          value={editorRules}
          onChange={setEditorRules}
          sameHours={sameHours}
          onSameHoursChange={setSameHours}
        />
      )}
      {error ? <Text tone="danger">{error}</Text> : null}
      <Button
        label={t("common.save")}
        loading={busy}
        disabled={readOnly}
        onPress={() => void save()}
      />
    </View>
  );
}

/** Read-only notice shown while the application is under review. */
export function ReviewLockBanner() {
  const { t } = useTranslation();
  return (
    <View
      accessibilityRole="alert"
      style={{
        backgroundColor: colors.warningTint,
        borderRadius: radius.card,
        padding: space.md,
      }}
    >
      <Text weight="bold">{t("providerSetup.readOnlyBanner")}</Text>
    </View>
  );
}
