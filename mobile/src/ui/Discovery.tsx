import { hasAnswer, readFailed } from "@shared/query/readPolicy";
import {
  resolveStudentEducationProfile,
  studentFirstNameFromProfile,
} from "@shared/tutoring/studentEducationProfile";
import { familyMemberSelectableForBabysitting } from "@shared/booking/babysittingRecipient";
import { useEffect, useMemo, useState } from "react";
import { Alert, View } from "react-native";
import { useTranslation } from "react-i18next";
import { useOnlineSessionsAvailable } from "@/lib/useOnlineSessionsAvailable";
import { normalizeServiceDeliveryMode } from "@shared/online/serviceMode";
import {
  useAddresses,
  useCategories,
  useMarketplaceServices,
  useProviders,
  useActiveFamilyMembers,
  useCustomerEducationProfile,
  useMyProfile,
  useApprovedTeachingCapabilitiesForProviders,
  useTeachingLevels,
} from "@/lib/queries";
import { localized, uniqueProviders } from "@/lib/presentation";
import { joinUiParts } from "@shared/format/uiJoin";
import { Page, QueryState, Choices, Field, Row, ui } from "./Page";
import { ProviderCard } from "./ProviderCard";
import { Text } from "./Text";
import { radius, serviceAccentForCategory, serviceColorForCategory, shadow, space } from "./theme";
import { CustomerSearchView } from "./customer/CustomerSearchView";
import { CustomerPageHeader } from "./CustomerPageHeader";
import { CustomerChips, CustomerEmpty, customerStyle } from "./customer/Primitives";
import { FilterChipRow, FilterSheet } from "./customer/FilterSheet";
import { Button } from "./Button";
import { Baby, Bell, GraduationCap, HeartHandshake, Search } from "lucide-react-native";
import { router } from "expo-router";
import { useBabysittingTerms, useElderCareTerms } from "@/lib/bookingQueries";
import { Chip } from "@/ui/customer/ElderCareBookingDetails";
import { ElderCareLicensedBadge, ElderCareTypeLabel } from "@/ui/customer/ElderCareTypeLabel";
import { normalizeAvatarStyle } from "@shared/avatar/avatarStyle";
import { sitterFitsChildren } from "@shared/booking/babysittingDetails";
import {
  CAREGIVER_GENDER_PREFERENCE,
  elderCareGenderEmptyOffer,
  type CaregiverGenderPreference,
} from "@shared/booking/elderCareDetails";
import {
  homeCategoryDbSlug,
  homeCategoryLessonSlug,
  isHomeCategoryId,
  servicesForHomeCategory,
} from "@shared/catalog/homeCategories";
import { categoryAllowsOnlineDiscovery } from "@shared/catalog/discoveryOnlineDelivery";
import {
  discoveryLessonGroupTagKey,
  discoveryLessonGroupTitleKey,
} from "@shared/catalog/discoveryLessonGroupCopy";
import {
  formatTeachingCapabilityLine,
  isTutoringCategorySlug,
  onlineTeachingCapabilities,
} from "@shared/tutoring/teachingCapabilities";
import { capabilitySessionPriceFromOption } from "@shared/tutoring/capabilitySessionPrice";
import { minTeachingSessionPrice } from "@shared/tutoring/tutoringCapabilitySubmitGate";
import { customerMoney } from "@/lib/customerFormat";
import { colors } from "./theme";
import { InPersonComingSoonCard } from "./customer/InPersonComingSoonCard";
import { defaultDoorServiceId } from "@shared/catalog/defaultDoorService";
import { isFixedPackage, packageLabel } from "@shared/pricing/servicePackages";
import {
  hasStudentEducation,
  tutoringMatchBadgeLabel,
  tutoringServiceKind,
} from "@shared/tutoring/tutoringProviderMatch";
import {
  buildLearnerOptions,
  filterProvidersByMatch,
  findLearner,
  initialLearnerId,
  learnerFamilyMemberId,
  learnerNeedsProfile,
  matchedCapabilityFor,
  noMatchDescription,
  shouldAskForWhom,
  skillLevels,
  subjectsForService,
} from "@shared/tutoring/studentLearnerFlow";
import { useTeachingSubjectServices, useTeachingSubjects } from "@/lib/provider/teachingQueries";
import { useSaveStudentEducationProfile } from "@/lib/bookingQueries";
import {
  useCurriculaWithStyle,
  useRememberedLearner,
  useRequestTutorAvailability,
} from "@/lib/studentMatchQueries";
import {
  LearnerChips,
  LevelChips,
  StudentProfileSteps,
  SubjectChips,
  gradeLabelFor,
} from "./customer/StudentMatchControls";
import { audienceForLearner, isLanguageServiceSlug } from "@shared/tutoring/lessonServices";
import { elderCareProviderPassesDiscoverySafety } from "@shared/booking/elderCareDiscoverySafety";
import {
  discoverySearchCategoryMatches,
  mergeDiscoverySearchProviders,
} from "@shared/catalog/discoverySearchMerge";

/** The "add your address" hint names who this door shows (issue 798). */
function addressHintKey(category: string | null | undefined) {
  if (category === "quran") return "customerHome.addressHintQuran";
  if (category === "babysitting") return "customerHome.addressHintBabysitting";
  if (category === "elderly-care") return "customerHome.addressHintElderCare";
  if (category) return "customerHome.addressHintTeachers";
  return "customerHome.addressHint";
}

export function Discovery({
  category: group,
  initialMode,
}: {
  category?: string;
  /** Opened from a link that asked for online lessons; still falls back to at home when online is closed. */
  initialMode?: "online";
}) {
  const { t, i18n } = useTranslation();
  // Each home group is its own DB category (tutoring, quran, music, babysitting).
  const homeGroup = isHomeCategoryId(group) ? group : null;
  const category = homeGroup ? homeCategoryDbSlug(homeGroup) : group;
  const lessonGroup = homeGroup ? homeCategoryLessonSlug(homeGroup) : null;
  const [term, setTerm] = useState("");
  const [filter, setFilter] = useState("all");
  const [addressId, setAddressId] = useState("");
  const [serviceId, setServiceId] = useState("");
  // The service picked automatically; choosing another one counts as an active filter.
  const [autoServiceId, setAutoServiceId] = useState("");
  const [serviceMode, setServiceMode] = useState<"in_person" | "online">(
    initialMode ?? "in_person",
  );
  const [modeTouched, setModeTouched] = useState(!!initialMode);
  const [sort, setSort] = useState("top");
  const [searchSort, setSearchSort] = useState<"default" | "price">("default");
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [bsKids, setBsKids] = useState<string[]>([]);
  // «هل الحالة تحتاج رعاية تمريضية؟» narrows this visit only; it is asked again at booking.
  const [needsNursing, setNeedsNursing] = useState<boolean | null>(null);
  const [caregiverGenderPreference, setCaregiverGenderPreference] =
    useState<CaregiverGenderPreference>("any");
  const [sheetOpen, setSheetOpen] = useState(false);
  const onlineCaps = useOnlineSessionsAvailable();
  const addresses = useAddresses();
  const categories = useCategories();
  const allServices = useMarketplaceServices(category);
  const services = {
    ...allServices,
    data: allServices.data
      ? homeGroup
        ? servicesForHomeCategory(allServices.data, homeGroup)
        : allServices.data
      : undefined,
  };
  const selectedAddress =
    addressId || addresses.data?.find((a) => a.is_default)?.id || addresses.data?.[0]?.id;
  // The admin can close online per category (music is at home only at launch, issue 639).
  const categoryRow = category
    ? (categories.data as { slug: string; online_allowed?: boolean | null }[] | undefined)?.find(
        (row) => row.slug === category,
      )
    : undefined;
  const categoryOnlineKnown = !category || hasAnswer(categories);
  const onlineChoosable =
    !!onlineCaps.data?.onlineSessions &&
    categoryOnlineKnown &&
    categoryAllowsOnlineDiscovery(group, categoryRow?.online_allowed);
  // No saved address usually means the customer lives outside our at-home zones:
  // start on online lessons, which are open across Egypt — never for a category
  // that has no online lessons.
  useEffect(() => {
    if (!modeTouched && onlineChoosable && addresses.isSuccess && !addresses.data?.length) {
      setServiceMode("online");
    }
  }, [modeTouched, onlineChoosable, addresses.isSuccess, addresses.data?.length]);
  // A category that loses online (or never had it) always browses at home.
  // Wait for the online switch to load, or a link that opens in online mode
  // (issue 666) would drop back to at home before we know online is open.
  const onlineSwitchKnown = onlineCaps.isSuccess || onlineCaps.isError;
  useEffect(() => {
    if (!onlineChoosable && categoryOnlineKnown && onlineSwitchKnown && serviceMode === "online") {
      setServiceMode("in_person");
    }
  }, [onlineChoosable, categoryOnlineKnown, onlineSwitchKnown, serviceMode]);
  const chooseMode = (mode: "in_person" | "online") => {
    setModeTouched(true);
    setServiceMode(mode);
  };
  const deliveryMode = normalizeServiceDeliveryMode(onlineChoosable ? serviceMode : "in_person");
  // Everyone in this door near the customer, whatever the service: picks the service the door
  // opens on, and tells "nobody offers this service" apart from "we are not in your area yet".
  // Without a category it is the same query as `a` below, so it costs nothing extra.
  const areaProviders = useProviders({
    categorySlug: category || "babysitting",
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
  });
  // Wait for the saved addresses too, or the pick would come from a list that ignores the area.
  const areaProvidersSettled =
    (addresses.isSuccess || addresses.isError) &&
    (areaProviders.isSuccess || areaProviders.isError);
  useEffect(() => {
    if (!category || serviceId || !services.data?.length || !areaProvidersSettled) return;
    const pick = defaultDoorServiceId(services.data, areaProviders.data);
    if (pick) {
      setServiceId(pick);
      setAutoServiceId(pick);
    }
  }, [category, services.data, serviceId, areaProvidersSettled, areaProviders.data]);
  const areaServed =
    !!category && deliveryMode === "in_person" && (areaProviders.data?.length ?? 0) > 0;
  const a = useProviders({
    categorySlug: category || "babysitting",
    serviceId: serviceId || undefined,
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
    caregiverGenderPreference: category === "elderly-care" ? caregiverGenderPreference : undefined,
  });
  // Teaching spans four categories; with a category set the queries share one key.
  const bTutoring = useProviders({
    categorySlug: category || "tutoring",
    serviceId: serviceId || undefined,
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
  });
  const bQuran = useProviders({
    categorySlug: category || "quran",
    serviceId: serviceId || undefined,
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
  });
  const bMusic = useProviders({
    categorySlug: category || "music",
    serviceId: serviceId || undefined,
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
  });
  const bLanguages = useProviders({
    categorySlug: category || "languages",
    serviceId: serviceId || undefined,
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
  });
  const bElderly = useProviders({
    categorySlug: category || "elderly-care",
    serviceId: serviceId || undefined,
    addressId: selectedAddress,
    serviceMode: deliveryMode,
    limit: category ? 50 : 60,
  });
  const b = {
    data:
      bTutoring.data || bQuran.data || bMusic.data || bLanguages.data
        ? [
            ...(bTutoring.data ?? []),
            ...(bQuran.data ?? []),
            ...(bMusic.data ?? []),
            ...(bLanguages.data ?? []),
          ]
        : undefined,
    isLoading: bTutoring.isLoading || bQuran.isLoading || bMusic.isLoading || bLanguages.isLoading,
    isError: [bTutoring, bQuran, bMusic, bLanguages].some(readFailed),
    refetch: () =>
      Promise.all([bTutoring.refetch(), bQuran.refetch(), bMusic.refetch(), bLanguages.refetch()]),
  };
  const members = useActiveFamilyMembers();
  const education = useCustomerEducationProfile();
  const profile = useMyProfile();
  const [rememberedLearner, rememberLearner] = useRememberedLearner();
  const [student, setStudentState] = useState("myself");
  const learners = buildLearnerOptions({
    selfFullName: profile.data?.full_name,
    selfProfile: education.data,
    children: (members.data ?? []).map((m) => ({
      id: m.id,
      full_name: m.full_name,
      education_curriculum_id: m.education_curriculum_id,
      education_level_id: m.education_level_id,
    })),
  });
  useEffect(() => {
    if (members.isSuccess)
      setStudentState(initialLearnerId(learners, rememberedLearner ?? student));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [members.isSuccess, members.data, rememberedLearner]);
  const setStudent = (id: string) => {
    setStudentState(id);
    rememberLearner(id);
    setSubjectId(null);
    setSkillLevelId(null);
    setEditingProfile(false);
    setDemandSent(false);
  };
  const [subjectId, setSubjectId] = useState<string | null>(null);
  const [skillLevelId, setSkillLevelId] = useState<string | null>(null);
  const [editingProfile, setEditingProfile] = useState(false);
  const [demandSent, setDemandSent] = useState(false);
  const curricula = useCurriculaWithStyle();
  const levels = useTeachingLevels();
  const subjects = useTeachingSubjects();
  const subjectServices = useTeachingSubjectServices();
  const saveProfile = useSaveStudentEducationProfile();
  const requestDemand = useRequestTutorAvailability();
  const searchElderIds = useMemo(
    () => (!category ? (bElderly.data ?? []).map((p) => p.id) : []),
    [category, bElderly.data],
  );
  const searchEcTerms = useElderCareTerms(searchElderIds, !category && searchElderIds.length > 0);
  const all = useMemo(
    () =>
      mergeDiscoverySearchProviders({
        filter,
        babysitting: a.data ?? [],
        teaching: b.data ?? [],
        elderCare: bElderly.data ?? [],
        elderTerms: searchEcTerms.data,
        needsNursing: null,
        unique: uniqueProviders,
      }),
    [filter, a.data, b.data, bElderly.data, searchEcTerms.data],
  );
  const searchSources = useMemo(
    () => [...(a.data ?? []), ...(b.data ?? []), ...(bElderly.data ?? [])],
    [a.data, b.data, bElderly.data],
  );
  const caps = useApprovedTeachingCapabilitiesForProviders(
    isTutoringCategorySlug(category) || !category ? all.map((p) => p.id) : [],
  );
  // Online browsing shows and matches only what can be taught online (issue 641).
  const visibleCaps =
    deliveryMode === "online" ? onlineTeachingCapabilities(caps.data ?? []) : (caps.data ?? []);
  const items = all
    .filter((p) => {
      const categoryMatches =
        filter === "all" ||
        (filter === "top" && Number(p.ratings.rating_avg) >= 4.85) ||
        discoverySearchCategoryMatches(filter, p, searchSources);
      return (
        categoryMatches &&
        (!term.trim() ||
          [p.profile.full_name, p.bio_ar, p.bio_en, p.city].some((v) =>
            String(v ?? "")
              .toLowerCase()
              .includes(term.trim().toLowerCase()),
          ))
      );
    })
    .sort((a, b) =>
      !category
        ? 0
        : sort === "price"
          ? Number(a.hourly_rate) - Number(b.hourly_rate)
          : sort === "experience"
            ? Number(b.years_experience) - Number(a.years_experience)
            : Number(b.ratings.rating_avg) - Number(a.ratings.rating_avg),
    );
  const studentProfile = resolveStudentEducationProfile({
    forWhom: student,
    customerProfile: education.data,
    customerFullName: profile.data?.full_name,
    familyMembers: (members.data ?? []).map((m) => ({
      id: m.id,
      full_name: m.full_name,
      education_curriculum_id: m.education_curriculum_id,
      education_level_id: m.education_level_id,
    })),
  });
  const selectedServiceSlug = (services.data ?? []).find((s) => s.id === serviceId)?.slug;
  const kind = tutoringServiceKind(selectedServiceSlug);
  const tutoringCategory = isTutoringCategorySlug(category) && !!serviceId;
  const learner = findLearner(learners, student);
  const serviceSubjects = subjectsForService(
    (subjects.data ?? []) as never,
    subjectServices.data ?? [],
    serviceId || null,
  );
  const skills = skillLevels((levels.data ?? []) as never);
  const subjectRow = serviceSubjects.find((s) => s.id === subjectId) ?? null;
  // School tutoring and homework match on the learner's system + grade (+ subject);
  // Quran and music match on subject + a level picked here (issue 536, PR 2).
  const schoolMatching = tutoringCategory && kind !== "skill";
  const needsProfile = schoolMatching && learnerNeedsProfile(learner, selectedServiceSlug);
  const strictMatching = schoolMatching
    ? hasStudentEducation({
        curriculumId: studentProfile.educationCurriculumId,
        levelId: studentProfile.educationLevelId,
      })
    : tutoringCategory && kind === "skill" && !!subjectRow && !!skillLevelId;
  const matchCriteria = strictMatching
    ? kind === "skill"
      ? {
          serviceId,
          subjectCode: subjectRow?.code ?? null,
          curriculumId: null,
          levelId: skillLevelId,
          // Languages: a child needs a tutor for kids, the customer one for adults.
          audience:
            isLanguageServiceSlug(selectedServiceSlug) && learner
              ? audienceForLearner(learner.kind === "child")
              : null,
        }
      : {
          serviceId,
          subjectCode: kind === "homework" ? null : (subjectRow?.code ?? null),
          curriculumId: studentProfile.educationCurriculumId,
          levelId: studentProfile.educationLevelId,
        }
    : null;
  const matched = matchCriteria ? filterProvidersByMatch(items, visibleCaps, matchCriteria) : items;
  // «تصفية» on a door narrows this same list and keeps service, child and subject (issue 797).
  const verifiedRanked = verifiedOnly ? matched.filter((p) => p.is_verified) : matched;
  // Babysitting: show only sitters who take every child picked here (age group and count).
  const babysittingDoor = category === "babysitting";
  const elderCareDoor = category === "elderly-care";
  const bsTerms = useBabysittingTerms(
    babysittingDoor ? verifiedRanked.map((p) => p.id) : [],
    babysittingDoor,
  );
  const ecTerms = useElderCareTerms(
    elderCareDoor ? verifiedRanked.map((p) => p.id) : [],
    elderCareDoor,
  );
  const bsChildren = (members.data ?? []).filter((m) => bsKids.includes(m.id));
  const ranked =
    babysittingDoor && bsChildren.length && bsTerms.data
      ? verifiedRanked.filter((p) =>
          sitterFitsChildren(
            bsTerms.data?.find((row) => row.provider_id === p.id) ?? null,
            bsChildren,
          ),
        )
      : elderCareDoor
        ? verifiedRanked.filter((p) => {
            const terms = ecTerms.data?.find((row) => row.provider_id === p.id);
            return elderCareProviderPassesDiscoverySafety(
              terms?.care_type ? { care_type: terms.care_type, licensed: !!terms.licensed } : null,
              needsNursing,
              { verified: p.is_verified },
            );
          })
        : verifiedRanked;
  const currentCurriculum =
    (curricula.data ?? []).find((c) => c.id === studentProfile.educationCurriculumId) ?? null;
  const currentLevel =
    (levels.data ?? []).find((l) => l.id === studentProfile.educationLevelId) ?? null;
  const uiLang: "ar" | "en" = i18n.language === "en" ? "en" : "ar";
  const nameOf = (row: { name_ar: string; name_en: string } | null | undefined) =>
    row ? (uiLang === "ar" ? row.name_ar : row.name_en) : null;
  const noMatchWhat = noMatchDescription({
    subject:
      kind === "homework"
        ? nameOf((services.data ?? []).find((s) => s.id === serviceId) as never)
        : nameOf(subjectRow),
    grade:
      kind === "skill"
        ? nameOf(skills.find((l) => l.id === skillLevelId))
        : gradeLabelFor(currentLevel as never, currentCurriculum, uiLang) || null,
    system: kind === "skill" ? null : nameOf(currentCurriculum),
  });
  const notifyMe = async () => {
    if (!serviceId || !matchCriteria) return;
    try {
      const res = await requestDemand.mutateAsync({
        serviceId,
        subjectId: kind === "homework" ? null : subjectId,
        curriculumId: matchCriteria.curriculumId,
        levelId: matchCriteria.levelId,
        serviceMode: deliveryMode === "online" ? "online" : "in_person",
        familyMemberId: learnerFamilyMemberId(student),
      });
      setDemandSent(true);
      Alert.alert(
        t(
          res?.status === "already_requested"
            ? "studentMatch.notifyAlready"
            : "studentMatch.notifyDone",
        ),
      );
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      Alert.alert(
        t(
          msg.includes("DEMAND_RATE_LIMITED")
            ? "studentMatch.notifyLimit"
            : "studentMatch.saveFailed",
        ),
      );
    }
  };
  const saveLearnerProfile = async (picked: { curriculumId: string; levelId: string }) => {
    try {
      await saveProfile.save({
        forWhom: student,
        education_curriculum_id: picked.curriculumId,
        education_level_id: picked.levelId,
      });
      setEditingProfile(false);
    } catch {
      Alert.alert(t("studentMatch.saveFailed"));
    }
  };
  // The school profile and subject questions live in the filter sheet: open it when they are needed.
  const needsProfileSheet = (needsProfile && schoolMatching) || editingProfile;
  useEffect(() => {
    if (needsProfileSheet) setSheetOpen(true);
  }, [needsProfileSheet]);
  const filterCount =
    (verifiedOnly ? 1 : 0) +
    (onlineChoosable && deliveryMode === "online" ? 1 : 0) +
    (bsKids.length ? 1 : 0) +
    (subjectId ? 1 : 0) +
    (skillLevelId ? 1 : 0) +
    (serviceId && autoServiceId && serviceId !== autoServiceId ? 1 : 0);
  const selectedService = (services.data ?? []).find((s) => s.id === serviceId);
  const selectedServiceChipLabel =
    (services.data ?? []).length > 1 && selectedService
      ? localized(selectedService, i18n.language)
      : undefined;
  const title = lessonGroup
    ? t(discoveryLessonGroupTitleKey(lessonGroup))
    : category
      ? localized(
          categories.data?.find((c) => c.slug === category),
          i18n.language,
        ) || t("home.chooseService")
      : t("search.title");
  const searchResults = useMemo(() => {
    let list = items;
    if (verifiedOnly) list = list.filter((p) => p.is_verified);
    if (searchSort === "price") {
      list = [...list].sort((a, b) => Number(a.hourly_rate ?? 0) - Number(b.hourly_rate ?? 0));
    }
    return list;
  }, [items, searchSort, verifiedOnly]);
  const searchElderTermsPending = !category && searchElderIds.length > 0 && searchEcTerms.isLoading;
  const searchElderTermsFailed =
    !category && searchElderIds.length > 0 && readFailed(searchEcTerms);
  const elderGenderEmpty =
    elderCareDoor &&
    elderCareGenderEmptyOffer({
      genderPreference: caregiverGenderPreference,
      searchCount: (a.data ?? []).length,
      listCount: items.length,
      sortedCount: ranked.length,
      searchSettled: a.isSuccess,
      needsNursing,
    });

  if (!category)
    return (
      <CustomerSearchView
        term={term}
        setTerm={setTerm}
        filter={filter}
        setFilter={setFilter}
        serviceId={serviceId}
        setServiceId={setServiceId}
        addressId={selectedAddress ?? ""}
        setAddressId={setAddressId}
        addresses={addresses}
        services={allServices}
        results={searchResults}
        sort={searchSort}
        setSort={setSearchSort}
        verifiedOnly={verifiedOnly}
        setVerifiedOnly={setVerifiedOnly}
        capabilities={visibleCaps}
        deliveryMode={deliveryMode}
        providers={{
          isLoading: a.isLoading || b.isLoading || bElderly.isLoading || searchElderTermsPending,
          isError: readFailed(a) || b.isError || readFailed(bElderly) || searchElderTermsFailed,
          refetch: () =>
            Promise.all([
              a.refetch(),
              b.refetch(),
              bElderly.refetch(),
              ...(searchElderIds.length > 0 ? [searchEcTerms.refetch()] : []),
            ]),
        }}
      />
    );
  // Nothing offered here yet: the "coming soon" card says it all, so no refine chips above it.
  const nothingHere =
    !!selectedAddress &&
    deliveryMode === "in_person" &&
    !a.isLoading &&
    !b.isLoading &&
    !matched.length &&
    !areaServed;
  return (
    <Page
      title={title}
      queries={[addresses, categories, services, a, b, members, education, caps]}
      header={
        <CustomerPageHeader
          title={title}
          serviceColor={serviceColorForCategory(category)}
          serviceIcon={
            category === "babysitting"
              ? Baby
              : category === "elderly-care"
                ? HeartHandshake
                : isTutoringCategorySlug(category)
                  ? GraduationCap
                  : undefined
          }
          serviceIconColor={serviceAccentForCategory(category)}
          serviceLessonSlug={lessonGroup}
          subtitle={(() => {
            if (lessonGroup) {
              const tagKey = discoveryLessonGroupTagKey(lessonGroup);
              return tagKey ? t(tagKey) : "";
            }
            const row = categories.data?.find((c) => c.slug === category);
            const doorBody =
              category === "babysitting"
                ? t("home.doors.babysitterBody")
                : category === "elderly-care"
                  ? t("home.doors.elderCareBody")
                  : "";
            return (
              (i18n.language === "ar" ? row?.description_ar : row?.description_en) ||
              row?.description_en ||
              doorBody
            );
          })()}
          backTo="/home"
        />
      }
    >
      <QueryState query={services} empty={!services.data?.length} />
      {elderCareDoor ? (
        <View style={{ gap: space.sm, padding: space.lg }} testID="elder-needs-nursing">
          <Text weight="bold">{t("elderCareBooking.needsNursingTitle")}</Text>
          <Text size="sm" tone="muted">
            {t("elderCareBooking.needsNursingHint")}
          </Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
            {[true, false].map((value) => (
              <Chip
                key={String(value)}
                role="radio"
                selected={needsNursing === value}
                label={t(
                  value ? "elderCareBooking.needsNursingYes" : "elderCareBooking.needsNursingNo",
                )}
                onPress={() => setNeedsNursing(value)}
              />
            ))}
          </View>
          {needsNursing === true ? (
            <Text size="sm" tone="muted">
              {t("elderCareBooking.nursesOnlyNote")}
            </Text>
          ) : null}
          <View style={{ gap: space.sm }} testID="elder-caregiver-gender">
            <Text weight="bold">{t("elderCareBooking.caregiverGenderTitle")}</Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: space.sm }}>
              {CAREGIVER_GENDER_PREFERENCE.map((g) => (
                <Chip
                  key={g}
                  role="radio"
                  selected={caregiverGenderPreference === g}
                  label={t(`elderCareBooking.caregiverGender.${g}`)}
                  onPress={() => setCaregiverGenderPreference(g)}
                />
              ))}
            </View>
          </View>
        </View>
      ) : null}
      {nothingHere ? null : (
        <FilterChipRow
          activeCount={filterCount}
          onOpen={() => setSheetOpen(true)}
          serviceLabel={selectedServiceChipLabel}
          value={sort}
          onChange={setSort}
          options={
            ranked.length
              ? [
                  { value: "top", label: t("category.sortTop") },
                  { value: "price", label: t("category.sortPrice") },
                  { value: "experience", label: t("category.sortExperience") },
                ]
              : []
          }
        />
      )}
      <FilterSheet visible={sheetOpen} onClose={() => setSheetOpen(false)}>
        {(services.data ?? []).length > 1 ? (
          <View style={{ gap: space.sm }}>
            <Text size="sm" weight="bold" tone="muted">
              {t("bookFlow.stepName.service")}
            </Text>
            <CustomerChips
              value={serviceId || (services.data?.[0]?.id ?? "")}
              onChange={setServiceId}
              options={[
                ...(services.data ?? []).map((s) => ({
                  value: s.id,
                  label: isFixedPackage(s)
                    ? joinUiParts(
                        [
                          localized(s, i18n.language),
                          t(
                            packageLabel(s, i18n.language).key,
                            packageLabel(s, i18n.language).values,
                          ),
                        ],
                        i18n.language,
                      )
                    : localized(s, i18n.language),
                })),
              ]}
            />
          </View>
        ) : null}
        {onlineChoosable ? (
          <View style={{ gap: space.sm }}>
            <Text size="sm" weight="bold" tone="muted">
              {t("providerPage.servicePlace")}
            </Text>
            <CustomerChips
              value={deliveryMode}
              onChange={(v) => chooseMode(v === "online" ? "online" : "in_person")}
              options={[
                { value: "in_person", label: t("search.deliveryInPerson") },
                { value: "online", label: t("search.deliveryOnline") },
              ]}
            />
          </View>
        ) : null}
        <View style={{ gap: space.sm }}>
          <Text size="sm" weight="bold" tone="muted">
            {t("category.filterTrust")}
          </Text>
          <CustomerChips
            value={verifiedOnly ? "verified" : "all"}
            onChange={(v) => setVerifiedOnly(v === "verified")}
            options={[
              { value: "all", label: t("customerSearch.all") },
              { value: "verified", label: t("customerSearch.verifiedOnly") },
            ]}
          />
        </View>
        {category === "babysitting" && (members.data ?? []).length ? (
          <View style={customerStyle.card}>
            <Text weight="bold">{t("babysittingBooking.childrenTitle")}</Text>
            <View style={ui.wrap}>
              {(members.data ?? [])
                .filter(
                  (m) =>
                    !m.date_of_birth ||
                    familyMemberSelectableForBabysitting(m, null).ok ||
                    bsKids.includes(m.id),
                )
                .map((m) => {
                  const on = bsKids.includes(m.id);
                  return (
                    <Button
                      key={m.id}
                      variant={on ? "primary" : "secondary"}
                      label={studentFirstNameFromProfile(m.full_name) ?? ""}
                      onPress={() =>
                        setBsKids((ids) => (on ? ids.filter((id) => id !== m.id) : [...ids, m.id]))
                      }
                    />
                  );
                })}
            </View>
            {bsChildren.some((m) => !m.date_of_birth) ? (
              <Text size="sm" tone="muted">
                {t("babysittingBooking.childBlocked.missing_dob")}
              </Text>
            ) : null}
          </View>
        ) : null}
        {isTutoringCategorySlug(category) ? (
          <QueryState
            query={{
              isLoading:
                members.isLoading || education.isLoading || curricula.isLoading || levels.isLoading,
              isError:
                members.isError ||
                education.isError ||
                curricula.isError ||
                levels.isError ||
                subjects.isError,
              refetch: () =>
                Promise.all([
                  members.refetch(),
                  education.refetch(),
                  curricula.refetch(),
                  levels.refetch(),
                  subjects.refetch(),
                  subjectServices.refetch(),
                ]),
            }}
          >
            <View style={{ gap: space.md }}>
              {shouldAskForWhom(learners) ? (
                <LearnerChips learners={learners} value={student} onChange={setStudent} />
              ) : (
                <LearnerChips
                  learners={learners.filter((l) => l.kind === "self")}
                  value={student}
                  onChange={setStudent}
                />
              )}
              {(needsProfile || editingProfile) && schoolMatching ? (
                <StudentProfileSteps
                  key={`${student}-${editingProfile}`}
                  title={
                    learner?.kind === "child" && learner.firstName
                      ? t("studentMatch.profileTitle", { name: learner.firstName })
                      : t("studentMatch.profileTitleSelf")
                  }
                  curricula={curricula.data ?? []}
                  levels={(levels.data ?? []) as never}
                  initialCurriculumId={learner?.curriculumId}
                  initialLevelId={learner?.levelId}
                  saving={saveProfile.isPending}
                  onDone={(picked) => void saveLearnerProfile(picked)}
                  onCancel={editingProfile ? () => setEditingProfile(false) : undefined}
                />
              ) : (
                <>
                  {schoolMatching && currentCurriculum ? (
                    <Text size="sm" weight="bold" tone="brand">
                      {joinUiParts(
                        [
                          nameOf(currentCurriculum),
                          gradeLabelFor(currentLevel as never, currentCurriculum, uiLang),
                        ].filter(Boolean) as string[],
                        i18n.language,
                      )}
                    </Text>
                  ) : null}
                  {kind !== "homework" ? (
                    <SubjectChips
                      subjects={serviceSubjects}
                      value={subjectId}
                      onChange={(id) => {
                        setSubjectId(id);
                        setDemandSent(false);
                      }}
                    />
                  ) : null}
                  {kind === "skill" && subjectId ? (
                    <LevelChips
                      levels={skills}
                      value={skillLevelId}
                      onChange={(id) => {
                        setSkillLevelId(id);
                        setDemandSent(false);
                      }}
                    />
                  ) : null}
                </>
              )}
            </View>
            <QueryState query={caps} />
          </QueryState>
        ) : null}
      </FilterSheet>
      {categories.isError ? <QueryState query={categories} /> : null}
      {selectedAddress || deliveryMode === "online" ? (
        <QueryState
          query={{
            isLoading:
              a.isLoading ||
              b.isLoading ||
              (strictMatching && caps.isLoading) ||
              (elderCareDoor && ecTerms.isLoading),
            isError:
              readFailed(a) ||
              b.isError ||
              (strictMatching && readFailed(caps)) ||
              (elderCareDoor && readFailed(ecTerms)),
            refetch: () =>
              Promise.all([a.refetch(), b.refetch(), caps.refetch(), ecTerms.refetch()]),
          }}
        >
          {!ranked.length && matchCriteria ? (
            <CustomerEmpty
              Icon={Search}
              title={t("studentMatch.noMatch", { what: noMatchWhat })}
              body={t("studentMatch.noMatchBody")}
            >
              <Button
                label={t("studentMatch.notifyMe")}
                icon={<Bell size={14} color={colors.surface} />}
                disabled={demandSent || requestDemand.isPending}
                onPress={() => void notifyMe()}
              />
              {kind !== "skill" ? (
                <Button
                  variant="secondary"
                  label={
                    learner?.kind === "child" && learner.firstName
                      ? t("studentMatch.editProfile", { name: learner.firstName })
                      : t("studentMatch.editProfileSelf")
                  }
                  onPress={() => setEditingProfile(true)}
                />
              ) : null}
            </CustomerEmpty>
          ) : !ranked.length &&
            (deliveryMode !== "in_person" || matched.length > 0 || areaServed) ? (
            // One empty state per page (issue 798): at home the "coming soon" card below says it all.
            <CustomerEmpty
              Icon={Search}
              title={
                elderGenderEmpty
                  ? t("elderCareBooking.noProvidersGenderTitle")
                  : t("customerRound2.noProviders")
              }
              body={
                elderGenderEmpty
                  ? t("elderCareBooking.noProvidersGenderBody")
                  : t("customerRound2.noProvidersBody")
              }
            >
              {elderGenderEmpty ? (
                <Button
                  label={t("elderCareBooking.caregiverGender.any")}
                  onPress={() => setCaregiverGenderPreference("any")}
                />
              ) : verifiedOnly ? (
                <Button
                  label={t("customerSearch.showAll")}
                  onPress={() => setVerifiedOnly(false)}
                />
              ) : null}
            </CustomerEmpty>
          ) : null}
          {/* "Not in your area yet" only when nobody nearby offers anything in this door. */}
          {!matched.length && deliveryMode === "in_person" && !areaServed ? (
            <InPersonComingSoonCard
              serviceId={serviceId || null}
              onShowOnline={onlineChoosable ? () => chooseMode("online") : undefined}
            />
          ) : null}
          <View style={{ gap: space.md }}>
            {ranked.map((p) => (
              <View
                key={p.id}
                style={{
                  borderRadius: radius.card,
                  backgroundColor: colors.surface,
                  overflow: "hidden",
                  ...shadow.card,
                }}
              >
                <ProviderCard
                  variant="list"
                  last
                  provider={p}
                  subtitle={
                    isTutoringCategorySlug(category)
                      ? (() => {
                          const matched =
                            matchCriteria != null
                              ? matchedCapabilityFor(p.id, visibleCaps, matchCriteria)
                              : null;
                          if (matched) {
                            return formatTeachingCapabilityLine({
                              subject:
                                i18n.language === "ar"
                                  ? matched.subjectNameAr
                                  : matched.subjectNameEn,
                              curriculum:
                                i18n.language === "ar"
                                  ? matched.curriculumNameAr
                                  : matched.curriculumNameEn,
                              level:
                                i18n.language === "ar"
                                  ? matched.levelNameAr
                                  : matched.levelNameEn,
                              durationMin: matched.durationMin,
                              price: capabilitySessionPriceFromOption(matched, deliveryMode),
                            });
                          }
                          const min = minTeachingSessionPrice(
                            visibleCaps.filter((row) => row.providerId === p.id),
                            deliveryMode,
                          );
                          return min != null
                            ? t("providerPage.perSession", {
                                price: customerMoney(min, i18n.language),
                              })
                            : undefined;
                        })()
                      : undefined
                  }
                  onPress={() => {
                    const cap = matchCriteria
                      ? matchedCapabilityFor(p.id, visibleCaps, matchCriteria)
                      : null;
                    const extra: Record<string, string> = {};
                    if (isTutoringCategorySlug(category) && learnerFamilyMemberId(student))
                      extra.forWhom = student;
                    if (babysittingDoor && bsKids[0]) extra.forWhom = bsKids[0];
                    if (cap) {
                      extra.capabilityId = cap.id;
                      extra.serviceId = cap.serviceId;
                    }
                    router.push({
                      pathname: "/provider/[id]",
                      params:
                        deliveryMode === "online"
                          ? { id: p.id, serviceMode: "online", ...extra }
                          : p.services[0]?.service?.id
                            ? { id: p.id, serviceId: p.services[0].service.id, ...extra }
                            : { id: p.id, ...extra },
                    });
                  }}
                />
                {matchCriteria && learner?.kind === "child" && studentProfile.studentFirstName ? (
                  <Text
                    size="xs"
                    weight="bold"
                    tone="brand"
                    style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}
                  >
                    {tutoringMatchBadgeLabel(studentProfile.studentFirstName, t)}
                  </Text>
                ) : null}
                {elderCareDoor ? (
                  <View
                    style={{ paddingHorizontal: space.lg, paddingBottom: space.md, gap: space.xs }}
                  >
                    <ElderCareTypeLabel
                      careType={ecTerms.data?.find((row) => row.provider_id === p.id)?.care_type}
                      gender={normalizeAvatarStyle(p.profile?.avatar_style)}
                    />
                    <ElderCareLicensedBadge
                      careType={ecTerms.data?.find((row) => row.provider_id === p.id)?.care_type}
                      licensed={ecTerms.data?.find((row) => row.provider_id === p.id)?.licensed}
                      gender={normalizeAvatarStyle(p.profile?.avatar_style)}
                    />
                    {(() => {
                      const skills =
                        ecTerms.data?.find((row) => row.provider_id === p.id)?.elder_care_skills ??
                        [];
                      return skills.length ? (
                        <Text size="xs" tone="muted">
                          {joinUiParts(
                            skills.map((s) =>
                              t(`elderCareBooking.skills.${s}`, { defaultValue: s }),
                            ),
                            i18n.language,
                          )}
                        </Text>
                      ) : null;
                    })()}
                  </View>
                ) : null}
              </View>
            ))}
          </View>
        </QueryState>
      ) : (
        <CustomerEmpty
          Icon={Search}
          title={t("customerHome.chooseArea")}
          body={t(addressHintKey(category))}
        >
          <Button label={t("addresses.addAddress")} onPress={() => router.push("/addresses/new")} />
          {onlineChoosable ? (
            <Button
              variant="secondary"
              label={t("onlineNationwide.showOnline")}
              onPress={() => chooseMode("online")}
            />
          ) : null}
        </CustomerEmpty>
      )}
    </Page>
  );
}
