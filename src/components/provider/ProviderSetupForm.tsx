import { Link } from "@tanstack/react-router";
import { proPath } from "@/lib/provider/proPath";
import {
  packageCrossesMidnight,
  packageDisplayEnd,
  type PackageService,
} from "@/lib/pricing/servicePackages";
import { timeChoiceLabel } from "@/lib/provider/scheduleDate";
import {
  workingHoursState,
  addPackageWorkingHours,
  isOvernightElderPackage,
} from "@/lib/provider/setupHelpers";
import { WeeklyHoursEditor } from "./WeeklyHoursEditor";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera } from "lucide-react";
import { SetupScreen } from "@/components/famio/SetupScreen";
import { NumberStepper } from "@/components/famio/NumberStepper";
import { CheckChip } from "@/components/famio/CheckChip";
import { TextField } from "@/components/famio/TextField";
import { BottomSheetSelect } from "@/components/famio/BottomSheetSelect";
import {
  buildReferencesPayload,
  isReferenceEmpty,
  type OnboardingReference,
} from "@/lib/provider/onboardingReferences";
import {
  extraChildPriceMax,
  setupDateOfBirth,
  hasSharedWorkingHours,
  type SetupSnapshot,
  type WorkingRule,
} from "@/lib/provider/setupHelpers";

import type { SetupItem } from "@/lib/provider/setupItems";
import { ELDER_PROVIDER_SKILLS, elderSkillsForCareType } from "@/lib/booking/elderCareDetails";
import {
  elderCareTermsInputValid,
  selectableElderCareCareTypes,
} from "@/lib/provider/elderCareTerms";
import { useElderCareAllowCompanions } from "@/lib/db/settings-queries";
import { PhoneNumberField } from "@/components/famio/PhoneNumberField";
import { rpcErrorKey } from "@/lib/rpcErrorMessage";
import { isReviewEditableItem } from "@/lib/provider/reviewLock";
export { setupItems, type SetupItem } from "@/lib/provider/setupItems";
export type SetupEdits = {
  file?: File;
  experience?: {
    years_experience?: number;
    bio_ar?: string;
    bio_en?: string;
    max_children_per_booking?: number;
    age_group_capabilities?: {
      code: string;
      years_experience: number | null;
      note: string | null;
    }[];
  };
  references?: { index: number; value: Partial<OnboardingReference> }[];
  personal?: { date_of_birth: string; governorate: string; area: string; full_address: string };
  rules?: WorkingRule[];
  /** Babysitting: extra price per additional child per hour, and special-needs experience. */
  babysittingTerms?: { extra_child_price: number; special_needs_experience: boolean };
  elderCareTerms?: { care_type: "nurse" | "companion"; skills: string[] };
  services?: PackageService[];
  applicationEditable?: boolean;
};
const emptyReference: OnboardingReference = {
  full_name: "",
  relationship: "",
  phone: "",
  notes: "",
};
const governorates = [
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
export function ProviderSetupForm({
  item,
  snapshot,
  references = [],
  rules = [],
  services = [],
  applicationEditable = true,
  readOnly = false,
  ageGroups = [],
  avatarUrl,
  onSave,
  onBack,
}: {
  item: Exclude<SetupItem, "subjects">;
  snapshot: SetupSnapshot;
  references?: OnboardingReference[];
  rules?: WorkingRule[];
  services?: PackageService[];
  applicationEditable?: boolean;
  /** Application is SUBMITTED or UNDER_REVIEW: the server refuses edits, so show the form read-only. */
  readOnly?: boolean;
  ageGroups?: { code: string; name_ar: string; name_en: string }[];
  avatarUrl?: string | null;
  onSave: (edits: SetupEdits) => Promise<void>;
  onBack: () => void;
}) {
  const { t, i18n } = useTranslation();
  const ar = i18n.language.startsWith("ar");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [attempted, setAttempted] = useState(false);
  // While the application is reviewed the server still accepts some items (shared list).
  const locked = readOnly && !isReviewEditableItem(item);
  const [file, setFile] = useState<File>();
  const [photo, setPhoto] = useState(avatarUrl);
  useEffect(() => {
    if (!file) {
      setPhoto(avatarUrl);
      return;
    }
    const url = URL.createObjectURL(file);
    setPhoto(url);
    return () => URL.revokeObjectURL(url);
  }, [file, avatarUrl]);
  const [years, setYears] = useState(snapshot.provider?.years_experience ?? 0);
  const [bio, setBio] = useState(
    ar ? (snapshot.provider?.bio_ar ?? "") : (snapshot.provider?.bio_en ?? ""),
  );
  const [maxChildren, setMaxChildren] = useState(snapshot.provider?.max_children_per_booking ?? 1);
  const [ages, setAges] = useState((snapshot.age_group_capabilities ?? []).map((row) => row.code));
  const [extraChildPrice, setExtraChildPrice] = useState(
    String(Number(snapshot.provider?.babysitting_extra_child_price ?? 0)),
  );
  const [specialNeeds, setSpecialNeeds] = useState(!!snapshot.provider?.special_needs_experience);
  const [careType, setCareType] = useState<"nurse" | "companion" | "">(
    (snapshot.provider as { care_type?: string | null })?.care_type === "companion"
      ? "companion"
      : (snapshot.provider as { care_type?: string | null })?.care_type === "nurse"
        ? "nurse"
        : "",
  );
  const [elderSkills, setElderSkills] = useState<string[]>(
    ((snapshot.provider as { elder_care_skills?: string[] | null })?.elder_care_skills ??
      []) as string[],
  );
  const allowCompanionsQ = useElderCareAllowCompanions();
  const allowCompanions = allowCompanionsQ.data ?? false;
  const elderCareTypeOptions = selectableElderCareCareTypes(allowCompanions);
  useEffect(() => {
    if (!allowCompanions && careType === "companion") setCareType("");
  }, [allowCompanions, careType]);
  const extraChildPriceNumber = Number(extraChildPrice || "0");
  const extraChildPriceLimit = extraChildPriceMax(snapshot);
  const extraChildPriceValid =
    Number.isFinite(extraChildPriceNumber) &&
    extraChildPriceNumber >= 0 &&
    extraChildPriceNumber <= extraChildPriceLimit;
  const [refs, setRefs] = useState([
    references[0] ?? { ...emptyReference },
    references[1] ?? { ...emptyReference },
  ]);
  const [refEdits, setRefEdits] = useState<NonNullable<SetupEdits["references"]>>([]);
  const [second, setSecond] = useState(!isReferenceEmpty(refs[1]));
  const [year, month, day] = (snapshot.details?.date_of_birth ?? "").split("-");
  const [birth, setBirth] = useState({ year: year ?? "", month: month ?? "", day: day ?? "" });
  const [governorate, setGovernorate] = useState(snapshot.details?.governorate ?? "");
  const [gender, setGender] = useState(snapshot.details?.gender ?? "");
  // Elder care approval checks the provider's gender (provider_elder_care_nurse_verified).
  const genderRequired = !!snapshot.needsElderCare;
  const [area, setArea] = useState(snapshot.details?.area ?? "");
  const [address, setAddress] = useState(snapshot.details?.full_address ?? "");
  const [hours, setHours] = useState<WorkingRule[]>(
    rules.map((row) => ({
      ...row,
      start_time: row.start_time.slice(0, 5),
      end_time: row.end_time.slice(0, 5),
    })),
  );
  const [sameHours, setSameHours] = useState(() => hasSharedWorkingHours(rules));
  const dob = setupDateOfBirth(birth.year, birth.month, birth.day);
  const valid =
    item === "photo"
      ? !!file || !!snapshot.profile?.avatar_url
      : item === "about"
        ? years >= 0 && years <= 40
        : item === "babysitting"
          ? ages.length > 0 && maxChildren >= 1 && maxChildren <= 6 && extraChildPriceValid
          : item === "elder-care"
            ? elderCareTermsInputValid(careType, { allowCompanions })
            : item === "reference"
              ? buildReferencesPayload(refs[0], refs[1]).ok
              : item === "personal"
                ? !!dob &&
                  !!governorate.trim() &&
                  !!area.trim() &&
                  !!address.trim() &&
                  (!genderRequired || gender === "male" || gender === "female")
                : hours.length > 0 && hours.every((r) => r.start_time < r.end_time);
  const save = async () => {
    if (locked || busy) return;
    if (!valid) {
      setAttempted(true);
      document.querySelector<HTMLElement>("[data-setup-invalid]")?.focus();
      return;
    }
    setBusy(true);
    setError("");
    try {
      const edits: SetupEdits =
        item === "photo"
          ? { file }
          : item === "about"
            ? { experience: { years_experience: years, [ar ? "bio_ar" : "bio_en"]: bio } }
            : item === "babysitting"
              ? {
                  experience: {
                    max_children_per_booking: maxChildren,
                    age_group_capabilities: ages.map((code) => {
                      const saved = snapshot.age_group_capabilities?.find(
                        (row) => row.code === code,
                      );
                      return {
                        code,
                        years_experience: saved?.years_experience ?? null,
                        note: saved?.note ?? null,
                      };
                    }),
                  },
                }
              : item === "reference"
                ? { references: refEdits }
                : item === "personal"
                  ? {
                      personal: {
                        date_of_birth: dob!,
                        governorate,
                        area,
                        full_address: address,
                        ...(gender ? { gender } : {}),
                      },
                    }
                  : { rules: hours };
      await onSave(
        item === "babysitting"
          ? {
              ...edits,
              babysittingTerms: {
                extra_child_price: extraChildPriceNumber,
                special_needs_experience: specialNeeds,
              },
            }
          : item === "elder-care"
            ? {
                elderCareTerms: {
                  care_type: careType as "nurse" | "companion",
                  skills: elderSkillsForCareType(elderSkills, careType),
                },
              }
            : edits,
      );
    } catch (e) {
      const key = rpcErrorKey(e);
      setError(t(key === "common.somethingWentWrong" ? "providerApply.saveError" : key));
    } finally {
      setBusy(false);
    }
  };
  const changeRef = (index: number, key: keyof OnboardingReference, value: string) => {
    setRefs((rows) => rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)));
    setRefEdits((rows) => [
      ...rows.filter((row) => row.index !== index),
      { index, value: { ...rows.find((row) => row.index === index)?.value, [key]: value } },
    ]);
  };
  const showErr = (bad: boolean) => attempted && bad;
  const fieldErr = (bad: boolean) =>
    showErr(bad) ? <p className="apply-field-error">{t("providerSetup.requiredField")}</p> : null;
  const numbers = (start: number, length: number) =>
    Array.from({ length }, (_, i) => ({ value: String(start + i), label: String(start + i) }));
  const dateOptions = {
    day: numbers(1, 31),
    month: numbers(1, 12),
    year: numbers(new Date().getFullYear() - 100, 83).reverse(),
  };
  const relationshipOptions = ["former_client", "colleague", "neighbor", "friend", "relative"].map(
    (key) => ({
      value: t(`providerSetup.relationships.${key}`, { lng: "ar" }),
      label: t(`providerSetup.relationships.${key}`),
    }),
  );
  const governorateOptions = governorates.map((key) => ({
    value: t(`providerSetup.governorates.${key}`, { lng: "ar" }),
    label: t(`providerSetup.governorates.${key}`),
  }));
  if (governorate && !governorateOptions.some((o) => o.value === governorate))
    governorateOptions.unshift({ value: governorate, label: governorate });
  return (
    <SetupScreen
      title={t(`providerSetup.titles.${item}`)}
      hint={t(`providerSetup.hints.${item}`)}
      onBack={onBack}
      onSave={() => void save()}
      disabled={false}
      busy={busy}
      error={error}
      missing={
        !valid
          ? t(`providerSetup.missing.${item === "elder-care" ? "elderCare" : item}`)
          : undefined
      }
      readOnlyNotice={locked ? t("providerSetup.readOnlyBanner") : undefined}
    >
      <fieldset disabled={busy || locked} className="contents">
        {item === "photo" && (
          <div className="grid justify-items-center gap-4">
            <div className="grid h-40 w-40 place-items-center overflow-hidden rounded-full bg-surface-2">
              {photo ? (
                <img
                  src={photo}
                  alt={t("providerApply.photo")}
                  className="h-full w-full object-cover"
                />
              ) : (
                <Camera size={48} />
              )}
            </div>
            <label className="apply-capture relative">
              <span>
                <Camera size={16} />
                {t("providerApply.capture")}
              </span>
              <input
                type="file"
                accept="image/jpeg,image/png"
                aria-label={t("providerApply.capture")}
                className="absolute inset-0 opacity-0"
                onChange={(e) => {
                  const next = e.target.files?.[0];
                  if (!next) return;
                  if (!/\.(jpe?g|png)$/i.test(next.name) || next.size > 10 * 1024 * 1024) {
                    setError(t("pro.onboardingWizard.uploadError"));
                    return;
                  }
                  setFile(next);
                  setError("");
                }}
              />
            </label>
          </div>
        )}
        {item === "about" && (
          <>
            <NumberStepper
              value={years}
              min={0}
              max={40}
              unitLabel={t("providerSetup.years")}
              onChange={setYears}
            />
            <label>
              <span className="apply-label">
                {t("providerApply.about")} ({t("providerApply.optionalBadge")})
              </span>
              <textarea
                className="apply-input !h-28 py-3"
                value={bio}
                onChange={(e) => setBio(e.target.value)}
              />
            </label>
            <p className="apply-label">{t("providerSetup.phrases")}</p>
            <div className="flex flex-wrap gap-2">
              {[0, 1, 2, 3, 4].map((index) => (
                <CheckChip
                  key={index}
                  selected={false}
                  onClick={() =>
                    setBio((value) =>
                      [value.trim(), t(`providerSetup.bioPhrases.p${index}`)]
                        .filter(Boolean)
                        .join(" "),
                    )
                  }
                >
                  {t(`providerSetup.bioPhrases.p${index}`)}
                </CheckChip>
              ))}
            </div>
          </>
        )}
        {item === "elder-care" && (
          <>
            <p className="apply-label">{t("providerSetup.elderCareType")}</p>
            <div
              className={`flex flex-wrap gap-2 ${showErr(!careType) ? "apply-invalid" : ""}`}
              tabIndex={-1}
              data-setup-invalid={showErr(!careType) ? "" : undefined}
            >
              {elderCareTypeOptions.map((type) => (
                <CheckChip
                  key={type}
                  selected={careType === type}
                  onClick={() => setCareType(type)}
                >
                  {t(`providerSetup.elderCareTypes.${type}`)}
                </CheckChip>
              ))}
            </div>
            {showErr(!careType) && (
              <p className="apply-field-error">{t("common.rpcErrors.elderCareTypeRequired")}</p>
            )}
            {careType === "companion" ? (
              <p className="apply-hint">{t("providerApply.wizard.careCompanionNoVisit")}</p>
            ) : null}
            <p className="apply-label">{t("providerSetup.elderCareSkills")}</p>
            <div className="flex flex-wrap gap-2">
              {elderSkillsForCareType(ELDER_PROVIDER_SKILLS, careType).map((skill) => (
                <CheckChip
                  key={skill}
                  selected={elderSkills.includes(skill)}
                  onClick={() =>
                    setElderSkills((current) =>
                      current.includes(skill)
                        ? current.filter((s) => s !== skill)
                        : [...current, skill],
                    )
                  }
                >
                  {t(`elderCareBooking.skills.${skill}`)}
                </CheckChip>
              ))}
            </div>
          </>
        )}
        {item === "babysitting" && (
          <>
            <p className="apply-label">{t("providerSetup.maxChildren")}</p>
            <NumberStepper
              value={maxChildren}
              min={1}
              max={6}
              unitLabel={t("providerSetup.children")}
              onChange={setMaxChildren}
            />
            <TextField
              label={t("providerSetup.extraChildPrice")}
              inputMode="numeric"
              dir="ltr"
              maxLength={4}
              value={extraChildPrice}
              onChange={(e) => setExtraChildPrice(e.target.value.replace(/\D/g, ""))}
            />
            <p
              className={
                extraChildPriceValid ? "text-xs text-muted-foreground" : "apply-field-error"
              }
            >
              {extraChildPriceValid
                ? t("providerSetup.extraChildPriceHint")
                : t("providerSetup.extraChildPriceInvalid", { max: extraChildPriceLimit })}
            </p>
            <CheckChip selected={specialNeeds} onClick={() => setSpecialNeeds((v) => !v)}>
              {t("providerSetup.specialNeedsExperience")}
            </CheckChip>
            <p className="apply-label">{t("providerSetup.ages")}</p>
            <div
              className={`flex flex-wrap gap-2 ${showErr(ages.length === 0) ? "apply-invalid" : ""}`}
              tabIndex={-1}
              data-setup-invalid={showErr(ages.length === 0) ? "" : undefined}
            >
              {ageGroups.map((row) => {
                const locked = snapshot.age_group_capabilities?.some(
                  (c) => c.code === row.code && (c.verified_at || c.verified_by),
                );
                return (
                  <CheckChip
                    key={row.code}
                    selected={ages.includes(row.code)}
                    disabled={!!locked}
                    onClick={() =>
                      setAges((current) =>
                        current.includes(row.code)
                          ? current.filter((c) => c !== row.code)
                          : [...current, row.code],
                      )
                    }
                  >
                    {ar ? row.name_ar : row.name_en}
                  </CheckChip>
                );
              })}
            </div>
            {fieldErr(ages.length === 0)}
          </>
        )}
        {item === "reference" && (
          <>
            {refs.slice(0, second ? 2 : 1).map((row, index) => (
              <div key={index} className="grid grid-cols-[minmax(0,1fr)] gap-4">
                <TextField
                  label={t("pro.onboardingWizard.refName")}
                  aria-invalid={
                    showErr(!isReferenceEmpty(row) && !row.full_name.trim()) ? true : undefined
                  }
                  data-setup-invalid={
                    showErr(!isReferenceEmpty(row) && !row.full_name.trim()) ? "" : undefined
                  }
                  value={row.full_name}
                  onChange={(e) => changeRef(index, "full_name", e.target.value)}
                />
                {fieldErr(!isReferenceEmpty(row) && !row.full_name.trim())}
                <BottomSheetSelect
                  label={t("pro.onboardingWizard.refRelationship")}
                  value={row.relationship}
                  options={[
                    ...relationshipOptions,
                    ...(row.relationship &&
                    !relationshipOptions.some((option) => option.value === row.relationship)
                      ? [{ value: row.relationship, label: row.relationship }]
                      : []),
                  ]}
                  onChange={(value) => changeRef(index, "relationship", value)}
                />
                <PhoneNumberField
                  id={`setup-reference-${index}-phone`}
                  label={t("pro.onboardingWizard.refPhone")}
                  value={row.phone}
                  onChange={(value) => changeRef(index, "phone", value)}
                />
              </div>
            ))}
            {!second && (
              <button
                type="button"
                className="min-h-11 text-start font-bold text-brand-text"
                onClick={() => setSecond(true)}
              >
                {t("providerSetup.secondReference")}
              </button>
            )}
          </>
        )}
        {item === "personal" && (
          <>
            <div
              className={`grid grid-cols-3 gap-2 ${showErr(!dob) ? "apply-invalid" : ""}`}
              data-setup-invalid={showErr(!dob) ? "" : undefined}
              tabIndex={-1}
            >
              {(["day", "month", "year"] as const).map((key) => (
                <BottomSheetSelect
                  key={key}
                  label={t(`providerSetup.${key}`)}
                  value={birth[key] ? String(Number(birth[key])) : ""}
                  options={dateOptions[key]}
                  onChange={(value) => setBirth((current) => ({ ...current, [key]: value }))}
                />
              ))}
            </div>
            {fieldErr(!dob)}
            <div
              className={showErr(genderRequired && !gender) ? "apply-invalid" : ""}
              data-setup-invalid={showErr(genderRequired && !gender) ? "" : undefined}
              tabIndex={-1}
            >
              <BottomSheetSelect
                label={t("pro.onboardingWizard.gender")}
                value={gender}
                options={[
                  { value: "female", label: t("pro.onboardingWizard.female") },
                  { value: "male", label: t("pro.onboardingWizard.male") },
                ]}
                onChange={setGender}
              />
            </div>
            {fieldErr(genderRequired && !gender)}
            <div className={showErr(!governorate.trim()) ? "apply-invalid" : ""}>
              <BottomSheetSelect
                label={t("pro.onboardingWizard.governorate")}
                value={governorate}
                options={governorateOptions}
                onChange={setGovernorate}
              />
            </div>
            {fieldErr(!governorate.trim())}
            <TextField
              label={t("pro.onboardingWizard.area")}
              aria-invalid={showErr(!area.trim()) ? true : undefined}
              data-setup-invalid={showErr(!area.trim()) ? "" : undefined}
              value={area}
              onChange={(e) => setArea(e.target.value)}
            />
            {fieldErr(!area.trim())}
            <TextField
              label={t("pro.onboardingWizard.address")}
              aria-invalid={showErr(!address.trim()) ? true : undefined}
              data-setup-invalid={showErr(!address.trim()) ? "" : undefined}
              value={address}
              onChange={(e) => setAddress(e.target.value)}
            />
            {fieldErr(!address.trim())}
          </>
        )}
        {item === "hours" &&
          workingHoursState(hours, services).missingPackages.map((service, index) => (
            <div
              key={index}
              className="rounded-2xl bg-amber-50 p-4 text-sm text-amber-900"
              role="status"
            >
              <p>
                {service.fixed_start_time?.slice(0, 5) === "18:00" && service.duration_min === 360
                  ? t("providerHoursFix.nightConflict")
                  : t("providerHoursFix.packageConflict", {
                      start: timeChoiceLabel(service.fixed_start_time!, i18n.language),
                      end: timeChoiceLabel(packageDisplayEnd(service), i18n.language),
                    })}
              </p>
              {isOvernightElderPackage(service) ? (
                <p className="mt-2">{t("providerHoursFix.overnightElderNote")}</p>
              ) : null}
              <div className="mt-2 flex flex-wrap gap-3">
                <button
                  type="button"
                  className="min-h-11 font-bold"
                  disabled={
                    !hours.length ||
                    (packageCrossesMidnight(service) && !isOvernightElderPackage(service))
                  }
                  onClick={() => {
                    setHours(addPackageWorkingHours(hours, service));
                    setSameHours(false);
                  }}
                >
                  {t(
                    service.fixed_start_time?.slice(0, 5) === "18:00"
                      ? "providerHoursFix.addNight"
                      : "providerHoursFix.addPackage",
                  )}
                </button>
                <Link
                  to={proPath(applicationEditable ? "/pro/apply" : "/pro/profile") as "/pro/apply"}
                  search={applicationEditable ? { step: 2 } : undefined}
                  hash={applicationEditable ? undefined : "requirements"}
                  className="inline-flex min-h-11 items-center underline"
                >
                  {t(
                    service.fixed_start_time?.slice(0, 5) === "18:00"
                      ? "providerHoursFix.removeNight"
                      : "providerHoursFix.editServices",
                  )}
                </Link>
              </div>
              {!hours.length && <p>{t("providerHoursFix.chooseDays")}</p>}
            </div>
          ))}
        {item === "hours" && (
          <WeeklyHoursEditor
            value={hours}
            onChange={setHours}
            sameHours={sameHours}
            onSameHoursChange={setSameHours}
          />
        )}
      </fieldset>
    </SetupScreen>
  );
}
