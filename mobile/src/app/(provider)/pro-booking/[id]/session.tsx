import { useEffect, useState } from "react";
import { space } from "@/ui/theme";
import { View, ActivityIndicator } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { fetchOnlineSessionToken } from "@/lib/onlineSessionApi";
import { useBookingParty } from "@/lib/provider/parties";
import { OnlineSessionPreJoin } from "@/ui/OnlineSessionPreJoin";
import { OnlineSessionRoom } from "@/ui/OnlineSessionRoom";
import { ProviderHeader } from "@/ui/provider/ProviderHeader";
import { Page } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { Button } from "@/ui/Button";

function onlineSessionErrorLabel(code: string, t: (key: string, opts?: { defaultValue?: string }) => string) {
  const key = `onlineSession.errors.${code}`;
  const translated = t(key, { defaultValue: "" });
  if (translated) return translated;
  return t("onlineSession.errors.server_error");
}

export default function ProviderOnlineSessionScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const partyQ = useBookingParty(id);
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "prejoin"; token: string; url: string }
    | { status: "ready"; token: string; url: string }
    | { status: "error"; code: string }
  >({ status: "loading" });

  useEffect(() => {
    let cancelled = false;
    setState({ status: "loading" });
    fetchOnlineSessionToken({ bookingId: id })
      .then((result) => {
        if (cancelled) return;
        if (!result.ok) setState({ status: "error", code: result.error });
        else setState({ status: "prejoin", token: result.token, url: result.url });
      })
      .catch(() => {
        if (!cancelled) setState({ status: "error", code: "server_error" });
      });
    return () => {
      cancelled = true;
    };
  }, [attempt, id]);

  return (
    <Page
      title={t("onlineSession.title")}
      scrollHeader
      header={<ProviderHeader title={t("onlineSession.title")} onBack={() => router.back()} />}
    >
      {state.status === "loading" ? (
        <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
          <ActivityIndicator />
        </View>
      ) : null}
      {state.status === "error" ? (
        <View style={{ gap: space.md, padding: space.lg }}>
          <Text size="h2" weight="bold">
            {t("onlineSession.joinFailedTitle")}
          </Text>
          <Text>{onlineSessionErrorLabel(state.code, t)}</Text>
          <Button label={t("onlineSession.retry")} onPress={() => setAttempt((n) => n + 1)} />
          <Button
            variant="secondary"
            label={t("onlineSession.preJoinBack")}
            onPress={() => router.back()}
          />
        </View>
      ) : null}
      {state.status === "prejoin" ? (
        <OnlineSessionPreJoin
          onReady={() =>
            setState({ status: "ready", token: state.token, url: state.url })
          }
          onCancel={() => router.back()}
        />
      ) : null}
      {state.status === "ready" ? (
        <OnlineSessionRoom
          bookingId={id!}
          token={state.token}
          serverUrl={state.url}
          otherName={partyQ.data?.other_name}
          party="provider"
          onLeave={() => router.replace({ pathname: "/pro-booking/[id]", params: { id } })}
        />
      ) : null}
    </Page>
  );
}