import { readFailed } from "@shared/query/readPolicy";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { router, useFocusEffect } from "expo-router";
import { QueryState, Row } from "@/ui/Page";
import { ProviderCard } from "@/ui/ProviderCard";
import { HomePromoStrip } from "@/ui/HomePromoStrip";
import { recentProviders } from "@/lib/presentation";
import { takeGuestIntent } from "@/lib/guest";
import {
  Platform,
  Pressable,
  ScrollView,
  RefreshControl,
  StyleSheet,
  View,
  useWindowDimensions,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { SafeAreaView } from "react-native-safe-area-context";
import { tabScrollContentPadding } from "@/ui/a11y";
import { useTranslation } from "react-i18next";
import {
  Baby,
  Bell,
  ChevronDown,
  GraduationCap,
  HeartHandshake,
  MapPin,
  ShieldCheck,
} from "lucide-react-native";
import {
  useCategories,
  useDefaultAddress,
  useMyProfile,
  useUnreadNotificationCount,
  useMyBookings,
  useFeaturedPromoCodes,
} from "@/lib/queries";
import { Text } from "@/ui/Text";
import { LessonIllustration } from "@/ui/lessons/LessonIllustration";
import {
  homeCategoryLessonSlug,
  visibleHomeDoors,
  type HomeDoorId,
} from "@shared/catalog/homeCategories";
import { BrandGradientBand } from "@/ui/v2/BrandGradientBand";
import { rowChevronIcon } from "@/ui/rtlNavigation";
import { colors, radius, serviceColors, serviceAccentForCategory, shadow, space } from "@/ui/theme";
import { HomeActiveBookingCard } from "@/ui/customer/HomeActiveBookingCard";
import { RatingPromptCard } from "@/ui/customer/RatingPromptCard";
import { FeeDebtBanner } from "@/ui/FeeDebtBanner";
import { useBookingParties } from "@/lib/queries";
import { customerHomeActiveBookings } from "@shared/home/activeHomeBookings";
import { useSession } from "@/lib/session";
import { maybePromptForStoreReview } from "@/lib/storeReviewPrompt";
import { latestCompletedBookingWithoutReview } from "@/lib/customerBookingsList";
import { dismissRatePrompt, loadDismissedRatePrompts } from "@/lib/ratePromptDismissals";
import { customerAreaLabel } from "../../../../../src/components/famio/customerAreaLabel";
import {
  bumpHomeFocusEffect,
  bumpHomeQueryFetch,
  homeFreezeDiagEnabled,
  homeFreezeLegacyMode,
  resetHomeFreezeDiagnostics,
} from "@/lib/homeFreezeDiagnostics";

const DOORS: Record<
  HomeDoorId,
  {
    surface: string;
    titleKey: string;
    bodyKey: string;
    /** One short line that fits the compact 2×2 tile (the full body stays the a11y hint). */
    shortKey: string;
    icon?: typeof Baby;
  }
> = {
  tutoring: {
    icon: GraduationCap,
    surface: serviceColors.tutoring,
    titleKey: "home.doors.tutorTitle",
    bodyKey: "home.doors.tutorBody",
    shortKey: "home.doors.tutorShort",
  },
  quran: {
    surface: serviceColors.quran,
    titleKey: "home.doors.quranTitle",
    bodyKey: "home.doors.quranBody",
    shortKey: "home.doors.quranShort",
  },
  music: {
    surface: serviceColors.music,
    titleKey: "home.doors.musicTitle",
    bodyKey: "home.doors.musicBody",
    shortKey: "home.doors.musicShort",
  },
  languages: {
    surface: serviceColors.languages,
    titleKey: "home.doors.languagesTitle",
    bodyKey: "home.doors.languagesBody",
    shortKey: "home.doors.languagesShort",
  },
  "elderly-care": {
    icon: HeartHandshake,
    surface: serviceColors["elderly-care"],
    titleKey: "home.doors.elderCareTitle",
    bodyKey: "home.doors.elderCareBody",
    shortKey: "home.doors.elderCareShort",
  },
  babysitting: {
    icon: Baby,
    surface: serviceColors.babysitting,
    titleKey: "home.doors.babysitterTitle",
    bodyKey: "home.doors.babysitterBody",
    shortKey: "home.doors.babysitterShort",
  },
};

export default function Home() {
  const { session } = useSession();
  const { t, i18n } = useTranslation();
  const cache = useQueryClient();
  const insets = useSafeAreaInsets();
  const { fontScale } = useWindowDimensions();
  const tabScrollPad = tabScrollContentPadding(fontScale, insets.bottom);
  const isAr = i18n.language !== "en";
  const profile = useMyProfile();
  const address = useDefaultAddress();
  const homeArea = address.data?.area ? customerAreaLabel(address.data.area, t) : "";
  const categories = useCategories();
  const unread = useUnreadNotificationCount();
  const bookings = useMyBookings();
  const [dismissedRatePrompts, setDismissedRatePrompts] = useState<Set<string> | null>(null);
  useEffect(() => {
    let alive = true;
    void loadDismissedRatePrompts().then((ids) => {
      if (alive) setDismissedRatePrompts(ids);
    });
    return () => {
      alive = false;
    };
  }, []);
  const rateTarget = useMemo(
    () =>
      dismissedRatePrompts
        ? latestCompletedBookingWithoutReview(bookings.data ?? [], {
            dismissedIds: dismissedRatePrompts,
          })
        : null,
    [bookings.data, dismissedRatePrompts],
  );
  const dismissRateTarget = (bookingId: string) => {
    setDismissedRatePrompts((prev) => new Set([...(prev ?? []), bookingId]));
    void dismissRatePrompt(bookingId);
  };
  const activeIds = useMemo(
    () => customerHomeActiveBookings(bookings.data ?? []).map((b) => b.id),
    [bookings.data],
  );
  const partyBookingIds = useMemo(() => {
    const ids = [...activeIds];
    if (rateTarget) ids.push(rateTarget.id);
    return ids;
  }, [activeIds, rateTarget]);
  const parties = useBookingParties(partyBookingIds);
  const promos = useFeaturedPromoCodes();
  const legacyFreeze = homeFreezeLegacyMode();
  const [refreshing, setRefreshing] = useState(false);
  const fetchWasActive = useRef<Record<string, boolean>>({});

  useEffect(() => {
    if (homeFreezeDiagEnabled()) resetHomeFreezeDiagnostics();
  }, []);

  useEffect(() => {
    if (!homeFreezeDiagEnabled()) return;
    const tracked: [string, boolean][] = [
      ["profile", profile.isFetching],
      ["address", address.isFetching],
      ["categories", categories.isFetching],
      ["unread", unread.isFetching],
      ["bookings", bookings.isFetching],
      ["parties", parties.isFetching],
      ["promos", promos.isFetching],
    ];
    for (const [key, active] of tracked) {
      if (active && !fetchWasActive.current[key]) bumpHomeQueryFetch(key);
      fetchWasActive.current[key] = active;
    }
  }, [
    profile.isFetching,
    address.isFetching,
    categories.isFetching,
    unread.isFetching,
    bookings.isFetching,
    parties.isFetching,
    promos.isFetching,
  ]);

  // A visitor who tapped "book" while browsing as a guest resumes at that provider.
  useEffect(() => {
    let cancelled = false;
    void takeGuestIntent().then((intent) => {
      if (cancelled || !intent) return;
      router.push({
        pathname: "/provider/[id]",
        params: intent.serviceId
          ? { id: intent.providerId, serviceId: intent.serviceId }
          : { id: intent.providerId },
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  useFocusEffect(
    useCallback(() => {
      void maybePromptForStoreReview(session?.user?.id);
      bumpHomeFocusEffect();
      if (legacyFreeze) {
        bumpHomeQueryFetch("bookingsFocusRefetch");
        void bookings.refetch();
      } else {
        bumpHomeQueryFetch("bookingsFocusInvalidate");
      }
      void cache.invalidateQueries({ queryKey: ["my-bookings"] });
      void cache.invalidateQueries({ queryKey: ["customer-fee-debts"] });
    }, [cache, legacyFreeze, bookings.refetch, session?.user?.id]),
  );
  const firstName = profile.data?.full_name?.split(" ")[0] || t("greetings.there");
  const recent = recentProviders(bookings.data ?? []);
  const returning = activeIds.length > 0 || recent.length > 0;
  const doors = visibleHomeDoors((categories.data ?? []).map((c) => c.slug));
  // Design (app v5, tile 4): the four main services as square tiles in this order,
  // then every other service (school lessons, music) as a wide strip.
  const TILE_ORDER: HomeDoorId[] = ["babysitting", "quran", "elderly-care", "languages"];
  const gridDoors = TILE_ORDER.filter((id) => doors.includes(id));
  const stripDoors = doors.filter((id) => !gridDoors.includes(id));
  const Chevron = rowChevronIcon(i18n.language);

  const renderDoor = (id: HomeDoorId, variant: "tile" | "strip") => {
    const door = DOORS[id];
    const Icon = door.icon;
    const lesson = homeCategoryLessonSlug(id);
    const strip = variant === "strip";
    return (
      <Pressable
        key={id}
        testID={`home-door-${id}`}
        onPress={() => router.push({ pathname: "/category/[id]", params: { id } })}
        accessibilityRole="button"
        accessibilityLabel={t(door.titleKey)}
        accessibilityHint={t(door.bodyKey)}
        style={({ pressed }) => [
          strip ? styles.strip : styles.door,
          { backgroundColor: door.surface },
          pressed && { opacity: 0.85, transform: [{ scale: 0.98 }] },
        ]}
      >
        <View style={styles.bubble} pointerEvents="none" />
        <View style={styles.tileIcon}>
          {lesson ? (
            <LessonIllustration serviceSlug={lesson} width={32} height={32} />
          ) : Icon ? (
            <Icon size={28} color={serviceAccentForCategory(id)} strokeWidth={2.1} />
          ) : null}
        </View>
        <View style={strip ? styles.stripText : styles.tileText}>
          <Text size="h2" weight="bold" numberOfLines={2}>
            {t(door.titleKey)}
          </Text>
          <Text size="caption" numberOfLines={1} style={{ color: colors.ink, opacity: 0.7 }}>
            {t(door.shortKey)}
          </Text>
        </View>
        {strip ? (
          <View style={styles.stripChevron}>
            <Chevron size={18} color={colors.ink} />
          </View>
        ) : null}
      </Pressable>
    );
  };

  const bookAgainSection =
    returning && recent.length ? (
      <View style={styles.sectionCompact}>
        <Text size="lg" weight="heavy">
          {t("mobile.bookAgain")}
        </Text>
        <QueryState query={bookings} empty={!recent.length}>
          {recent.map((p) => (
            <ProviderCard key={p.id} provider={p} />
          ))}
        </QueryState>
      </View>
    ) : null;

  return (
    <ScrollView
      refreshControl={
        <RefreshControl
          refreshing={refreshing}
          tintColor={colors.brand}
          onRefresh={async () => {
            setRefreshing(true);
            try {
              const core = [profile, address, categories, unread, bookings, promos].map((q) =>
                q.refetch(),
              );
              if (legacyFreeze || activeIds.length) core.push(parties.refetch());
              await Promise.all(core);
              if (legacyFreeze) {
                await cache.refetchQueries({ queryKey: ["providers"], type: "active" });
              }
            } finally {
              setRefreshing(false);
              if (!legacyFreeze) {
                void cache.refetchQueries({ queryKey: ["providers"], type: "active" });
              }
            }
          }}
        />
      }
      style={[styles.page, { direction: isAr ? "rtl" : "ltr" }]}
      contentContainerStyle={{ paddingBottom: tabScrollPad }}
    >
      <BrandGradientBand testID="home-gradient-header">
        <SafeAreaView edges={["top"]}>
          <View style={[styles.topRow, { paddingHorizontal: space.xl }]}>
            <Pressable
              onPress={() => router.push("/addresses")}
              style={({ pressed }) => [styles.chip, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel={homeArea || t("customerHome.chooseArea")}
            >
              <MapPin size={18} color={colors.brandForeground} strokeWidth={2.4} />
              <Text
                size="label"
                weight="bold"
                numberOfLines={1}
                style={{ flexShrink: 1, color: colors.brandForeground }}
              >
                {homeArea || t("customerHome.chooseArea")}
              </Text>
              <ChevronDown size={14} color={colors.brandForeground} />
            </Pressable>
            <Pressable
              onPress={() => router.push("/notifications")}
              style={({ pressed }) => [styles.bell, pressed && { opacity: 0.8 }]}
              accessibilityRole="button"
              accessibilityLabel={t("common.notifications")}
            >
              <Bell size={22} color={colors.brandForeground} />
              {(unread.data ?? 0) > 0 ? <View testID="home-unread" style={styles.dot} /> : null}
            </Pressable>
          </View>

          <View style={{ paddingHorizontal: space.xl }}>
            <Text
              weight="bold"
              size="caption"
              style={{ marginTop: space.lg, color: colors.overlayWhite85 }}
            >
              {firstName
                ? t("greetings.withName", { greeting: t("greetings.hello"), name: firstName })
                : t("greetings.hello")}
            </Text>
            <Text size="h1" weight="bold" style={{ color: colors.brandForeground }}>
              {t("home.headline")}
            </Text>
          </View>
          <View style={{ height: space.xxxl + space.sm }} />
        </SafeAreaView>
      </BrandGradientBand>

      {/* Doors overlap the bottom of the pink header (app v5, tile 4): a 2-column grid,
          then Music as a wide strip. They come first so a new booking never needs scrolling. */}
      <View style={styles.doorsSection}>
        <QueryState query={categories} empty={!doors.length} emptyKey="home.doors.empty">
          <View style={styles.doors}>
            {gridDoors.map((id) =>
              renderDoor(
                id,
                gridDoors.length % 2 === 1 && id === gridDoors[gridDoors.length - 1]
                  ? "strip"
                  : "tile",
              ),
            )}
            {stripDoors.map((id) => renderDoor(id, "strip"))}
          </View>
        </QueryState>
      </View>

      <FeeDebtBanner />

      {bookings.data ? (
        <HomeActiveBookingCard bookings={bookings.data} parties={parties.data} />
      ) : null}
      {rateTarget ? (
        <RatingPromptCard
          testID="home-rate-prompt"
          bookingId={rateTarget.id}
          onDismiss={() => dismissRateTarget(rateTarget.id)}
          providerName={
            parties.data?.get(rateTarget.id)?.other_name ||
            rateTarget.provider?.profile.full_name ||
            t("provider2.unnamed")
          }
        />
      ) : null}

      {bookAgainSection}

      {readFailed(promos) ? (
        <QueryState query={promos} />
      ) : promos.data?.length ? (
        <ScrollView
          horizontal
          nestedScrollEnabled={Platform.OS === "android"}
          testID="home-promos"
          snapToInterval={284}
          decelerationRate="fast"
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ paddingHorizontal: space.xl, gap: space.md }}
          style={{ marginTop: space.xxxl }}
        >
          {promos.data.map((p) => (
            <HomePromoStrip key={p.id} offer={p} />
          ))}
        </ScrollView>
      ) : null}
      <View style={styles.sectionCompact}>
        {address.isSuccess && !address.data ? (
          <Row
            label={t("customerHome.chooseArea")}
            detail={t("customerHome.addressHint")}
            href="/addresses"
          />
        ) : null}
        {["home.trust1", "home.trust2", "home.trust3"].map((k) => (
          <View
            key={k}
            style={{
              flexDirection: "row",
              alignItems: "center",
              gap: space.md,
              paddingVertical: space.sm,
            }}
          >
            <ShieldCheck size={20} color={colors.brand} accessible={false} />
            <Text tone="muted" size="sm" style={{ flex: 1 }}>
              {t(k)}
            </Text>
          </View>
        ))}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  topRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: space.md,
    paddingTop: space.lg,
  },
  chip: {
    flexShrink: 1,
    minHeight: 38,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    paddingHorizontal: space.md + 2,
    borderRadius: radius.pill,
    backgroundColor: colors.overlayWhite20,
  },
  bell: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.overlayWhite20,
    alignItems: "center",
    justifyContent: "center",
  },
  dot: {
    position: "absolute",
    top: 10,
    end: 10,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.brand,
    borderWidth: 2,
    borderColor: colors.surface,
  },
  section: { paddingHorizontal: space.xl, paddingTop: space.xxl, gap: space.md },
  sectionCompact: { paddingHorizontal: space.xl, paddingTop: space.lg, gap: space.md },
  // Pulls the doors up over the pink header's curved bottom edge (design: -44).
  doorsSection: {
    paddingHorizontal: space.xl,
    marginTop: -(space.xxxl + space.md),
    gap: space.md,
  },
  doors: { flexDirection: "row", flexWrap: "wrap", gap: space.md },
  door: {
    flexGrow: 1,
    flexBasis: "45%",
    minHeight: 150,
    borderRadius: radius.tile,
    padding: space.lg,
    justifyContent: "space-between",
    overflow: "hidden",
  },
  tileText: { gap: space.xs },
  strip: {
    flexBasis: "100%",
    minHeight: 84,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md + 2,
    borderRadius: radius.tile,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    overflow: "hidden",
  },
  stripText: { flex: 1, gap: space.xs },
  stripChevron: {
    width: 40,
    height: 40,
    borderRadius: radius.pill,
    backgroundColor: colors.overlayWhite60,
    alignItems: "center",
    justifyContent: "center",
  },
  // Soft white circle in the bottom-start corner of every door.
  bubble: {
    position: "absolute",
    start: -26,
    bottom: -34,
    width: 110,
    height: 110,
    borderRadius: radius.pill,
    backgroundColor: colors.overlayWhite35,
  },
  tileIcon: {
    width: 52,
    height: 52,
    borderRadius: radius.iconTile,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
    ...shadow.iconTile,
  },
});

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { CustomerErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
