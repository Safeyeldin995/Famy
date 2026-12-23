import { Redirect } from "expo-router";
import { Tabs } from "expo-router/tabs";
import { useTranslation } from "react-i18next";
import { useSession } from "@/lib/session";
import { PushHome } from "@/lib/pushHome";
import { CustomerBottomNav } from "@/ui/CustomerBottomNav";

export default function CustomerTabs() {
  const { session, ready } = useSession();
  const { t, i18n } = useTranslation();
  if (ready && !session) return <Redirect href="/login" />;
  return (
    <>
      <PushHome />
      <Tabs
        tabBar={(props) => <CustomerBottomNav {...props} />}
        screenOptions={{
          headerShown: false,
          tabBarStyle: { display: "none" },
        }}
      >
        <Tabs.Screen name="home" options={{ title: t("nav.home") }} />
        <Tabs.Screen name="bookings" options={{ title: t("nav.myBookings") }} />
        <Tabs.Screen name="profile" options={{ title: t("nav.profile") }} />
      </Tabs>
    </>
  );
}
