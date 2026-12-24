import { Redirect } from "expo-router";
import { Tabs } from "expo-router/tabs";
import { useSession } from "@/lib/session";
import { PushHome } from "@/lib/pushHome";
import { ProviderGate } from "@/ui/provider/ProviderGate";
import { ProviderBottomNav } from "@/ui/ProviderBottomNav";

export default function ProviderTabs() {
  const { session, ready } = useSession();
  if (ready && !session) return <Redirect href="/login" />;
  return (
    <ProviderGate>
      <PushHome />
      <Tabs
        tabBar={(props) => <ProviderBottomNav {...props} />}
        screenOptions={{
          headerShown: false,
          tabBarStyle: { display: "none" },
        }}
      >
        <Tabs.Screen name="dashboard" />
        <Tabs.Screen name="jobs" />
        <Tabs.Screen name="earnings" />
        <Tabs.Screen name="pro-profile" />
      </Tabs>
    </ProviderGate>
  );
}
