import { useState } from "react";
import { Page, QueryState, ActionError } from "@/ui/Page";
import { Pressable, StyleSheet, View } from "react-native";
import { router } from "expo-router";
import { useTranslation } from "react-i18next";
import {
  Globe,
  LogOut,
  MapPin,
  Users,
  Bell,
  HelpCircle,
  FileText,
  Shield,
  Heart,
  MessageCircle,
  Wallet,
  UserCheck,
  UserX,
} from "lucide-react-native";
import { memberAgeFromDate } from "@shared/familyMemberAge";
import { formatEgyptPhoneInternationalDisplay } from "@shared/otp/normalizePhone";
import { reloadAppAsync } from "expo";
import { applyDirection, saveLanguage } from "@/lib/i18n";
import { useMyProfile, useDefaultAddress } from "@/lib/queries";
import { unreadConversationCount, useConversations } from "@/lib/chatQueries";
import { signOutWithPushRevoke } from "@/lib/push";
import { Button } from "@/ui/Button";
import { Text } from "@/ui/Text";
import { colors, radius, shadow, space } from "@/ui/theme";
import { CustomerProfilePhoto } from "@/ui/customer/CustomerProfilePhoto";
import { AvatarStyleSetting } from "@/ui/AvatarStyleSetting";
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { CustomerMenuSection, CustomerMenuRow } from "@/ui/customer/Primitives";
import { customerAreaLabel } from "../../../../../src/components/famio/customerAreaLabel";

export default function Profile() {
  const { t, i18n } = useTranslation();
  const profile = useMyProfile();
  const address = useDefaultAddress();
  const conversations = useConversations();
  const dob = (profile.data as { date_of_birth?: string | null } | undefined)?.date_of_birth;
  const age = dob ? memberAgeFromDate(dob)?.years : null;
  const isMinorStudent = age != null && age >= 12 && age < 18;
  const messageUnread = unreadConversationCount(conversations.data);
  const [actionError, setActionError] = useState(false);

  const switchLanguage = async () => {
    const next = i18n.language === "en" ? "ar" : "en";
    await saveLanguage(next);
    await i18n.changeLanguage(next);
    // Layout direction only changes after a reload in React Native.
    if (applyDirection(next)) await reloadAppAsync();
  };

  return (
    <Page
      tab
      title={t("nav.profile")}
      queries={[profile, address, conversations]}
      header={
        <View testID="profile-gradient-header">
          <CustomerPageHeader
            title={t("profile.title")}
            right={
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t(
                  i18n.language === "ar" ? "common.switchToEnglish" : "common.switchToArabic",
                )}
                style={styles.language}
                onPress={() => void switchLanguage().catch(() => setActionError(true))}
              >
                <Text size="xs" weight="heavy">
                  {t(i18n.language === "ar" ? "common.langShortEn" : "common.langShortAr")}
                </Text>
              </Pressable>
            }
          />
        </View>
      }
      contentStyle={{ gap: 0, paddingTop: space.lg }}
    >
      <QueryState query={profile}>
        <View style={[styles.card, { flexDirection: "row", alignItems: "center", gap: space.xl }]}>
          <CustomerProfilePhoto
            src={profile.data?.avatar_url}
            avatarStyle={profile.data?.avatar_style}
            name={profile.data?.full_name || t("profile.famioUser")}
          />
          <View style={{ flex: 1, gap: space.xs }}>
            <Text size="xl" weight="heavy">
              {profile.data?.full_name || t("profile.famioUser")}
            </Text>
            {profile.data?.phone ? (
              <Text tone="muted" weight="bold" style={{ direction: "ltr" }}>
                {formatEgyptPhoneInternationalDisplay(profile.data.phone)}
              </Text>
            ) : null}
            <Pressable
              accessibilityRole="link"
              accessibilityLabel={t("customerHome.profileEdit")}
              onPress={() => router.push("/setup")}
              style={{ minHeight: 44, justifyContent: "center" }}
            >
              <Text size="xs" weight="bold" style={{ color: colors.brand }}>
                {t("customerHome.profileEdit")}
              </Text>
            </Pressable>
          </View>
        </View>
      </QueryState>
      {profile.data ? (
        <View style={{ paddingTop: space.lg }}>
          <AvatarStyleSetting
            value={profile.data.avatar_style}
            name={profile.data.full_name || t("profile.famioUser")}
            hasPhoto={!!profile.data.avatar_url}
          />
        </View>
      ) : null}
      <View style={{ paddingTop: space.lg }}>
        <CustomerMenuSection title={t("profile.myFamio")}>
          <CustomerMenuRow
            Icon={Heart}
            label={t("profile.favorites")}
            onPress={() => router.push("/favorites")}
          />
          <CustomerMenuRow
            Icon={Wallet}
            label={t("wallet.title")}
            onPress={() => router.push("/wallet")}
          />
          <CustomerMenuRow
            Icon={MessageCircle}
            label={t("nav.messages")}
            badge={messageUnread}
            onPress={() => router.push("/messages")}
          />
          <CustomerMenuRow
            Icon={MapPin}
            label={t("profile.addresses")}
            detail={
              address.data?.area
                ? customerAreaLabel(address.data.area, t)
                : t("profile.addAddress")
            }
            onPress={() => router.push("/addresses")}
          />
          {/* One place for children and family, with progress on each card (issue 800). */}
          <CustomerMenuRow
            Icon={Users}
            label={t("profile.family")}
            detail={t("profile.familySub")}
            onPress={() => router.push("/family-members")}
            last={!isMinorStudent}
          />
          {isMinorStudent ? (
            <CustomerMenuRow
              Icon={UserCheck}
              label={t("studentParentLink.manageContact")}
              detail={t("studentParentLink.title")}
              onPress={() => router.push("/student-parent-link")}
              last
            />
          ) : null}
        </CustomerMenuSection>
        <CustomerMenuSection title={t("profile.preferences")}>
          <CustomerMenuRow
            Icon={Bell}
            label={t("common.notifications")}
            detail={t("notifPrefs.title")}
            onPress={() => router.push("/notification-preferences")}
          />
          <CustomerMenuRow
            Icon={UserX}
            label={t("ugc.blockedUsersTitle")}
            onPress={() => router.push("/blocked-users")}
          />
          <CustomerMenuRow
            Icon={Globe}
            label={t("profile.language")}
            detail={t(i18n.language === "en" ? "common.english" : "common.arabic")}
            onPress={() => void switchLanguage().catch(() => setActionError(true))}
            last
          />
        </CustomerMenuSection>
        <CustomerMenuSection title={t("profile.support")}>
          <CustomerMenuRow
            testID="profile-help-link"
            Icon={HelpCircle}
            label={t("profile.help")}
            onPress={() => router.push("/help")}
          />
          <CustomerMenuRow
            Icon={FileText}
            label={t("profile.terms")}
            onPress={() => router.push({ pathname: "/content/[key]", params: { key: "terms" } })}
          />
          <CustomerMenuRow
            Icon={Shield}
            label={t("profile.privacy")}
            onPress={() => router.push({ pathname: "/content/[key]", params: { key: "privacy" } })}
            last
          />
        </CustomerMenuSection>
        <ActionError error={actionError} />
        <View style={{ gap: space.sm, marginTop: space.xxl }}>
          <Button
            variant="secondary"
            label={t("profile.logout")}
            icon={<LogOut size={18} color={colors.destructive} />}
            onPress={async () => {
              const { error } = await signOutWithPushRevoke();
              if (error) {
                setActionError(true);
                return;
              }
              router.replace("/login");
            }}
          />
        </View>
        <Button
          variant="ghost"
          label={t("accountDeletion.menuLabel")}
          onPress={() => router.push("/delete-account")}
        />
      </View>
    </Page>
  );
}

const styles = StyleSheet.create({
  language: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: radius.lg,
    backgroundColor: colors.surface2,
  },
  card: {
    padding: space.lg,
    borderRadius: radius.card,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
});

// A crash on this screen shows a retry screen instead of closing the app (issue 673).
export { CustomerErrorBoundary as ErrorBoundary } from "@/ui/AppErrorBoundary";
