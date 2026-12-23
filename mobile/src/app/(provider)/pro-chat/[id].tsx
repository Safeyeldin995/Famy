import { readFailed } from "@shared/query/readPolicy";
import { useEffect, useRef, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Stack, router, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ArrowLeft, ArrowRight, ShieldCheck } from "lucide-react-native";
import { SafeAreaView, useSafeAreaInsets } from "react-native-safe-area-context";
import {
  CONTACT_BLOCKED_MESSAGE,
  containsContactInfo,
  containsAbusiveLanguage,
  useConversation,
  useMarkBookingMessagesRead,
  useMessages,
  useSendMessage,
  chatPhaseForStatus,
} from "@/lib/chatQueries";
import { ChatClosedFooter, ChatPhaseNote } from "@/ui/chat/ChatClosedFooter";
import { chatComposerVisible, isChatClosedError } from "@/ui/chat/chatThreadPresentation";
import { useSession } from "@/lib/session";
import { Avatar } from "@/ui/ProviderCard";
import { ChatComposer } from "@/ui/chat/ChatComposer";
import { MessageBubble } from "@/ui/chat/MessageBubble";
import { Button } from "@/ui/Button";
import { combineQueries } from "@/ui/combineQueries";
import { QueryState, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { colors, radius, space } from "@/ui/theme";
import { ChatThreadSkeleton } from "@/ui/Skeleton";
import { ChatThreadSafetyMenu } from "@/ui/ugc/ChatThreadSafetyMenu";
import { UgcReportSheet } from "@/ui/ugc/UgcReportSheet";

export default function ProviderChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const { session } = useSession();
  const meId = session?.user.id ?? null;
  const conv = useConversation(id);
  const msgs = useMessages(id);
  const send = useSendMessage(id);
  const markRead = useMarkBookingMessagesRead();
  const list = useRef<FlatList>(null);
  const [draft, setDraft] = useState("");
  const [warning, setWarning] = useState<string | null>(null);
  const [reportMessageId, setReportMessageId] = useState<string | null>(null);

  useEffect(() => {
    const bookingId = conv.data?.booking_id;
    if (bookingId && (msgs.data?.length ?? 0) > 0) markRead.mutate(bookingId);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- mark read when thread loads
  }, [conv.data?.booking_id, msgs.data?.length]);

  const otherName = conv.data?.other?.full_name || t("profile.famioUser");
  const otherAvatar = conv.data?.other?.avatar_url ?? null;
  const otherAvatarStyle = conv.data?.other?.avatar_style ?? null;
  const phase = chatPhaseForStatus(conv.data?.booking_status ?? undefined);
  const showComposer = chatComposerVisible(phase);

  const handleSend = (body: string) => {
    if (!body.trim() || send.isPending) return;
    if (containsContactInfo(body)) {
      setWarning(t("bookingChat.contactBlocked", CONTACT_BLOCKED_MESSAGE));
      return;
    }
    if (containsAbusiveLanguage(body)) {
      setWarning(t("ugc.abusiveText"));
      return;
    }
    send.mutate(body, {
      onSuccess: () => {
        setWarning(null);
        setDraft("");
      },
      onError: (e: unknown) => {
        if (isChatClosedError(e)) {
          setWarning(t("bookingChat.closedThreadNote"));
          return;
        }
        const msg = e instanceof Error ? e.message : "";
        if (msg.includes("user_blocked")) setWarning(t("ugc.blockedThreadNote"));
        else if (msg === "contact_masked")
          setWarning(t("bookingChat.contactBlocked", CONTACT_BLOCKED_MESSAGE));
        else if (msg === "abusive_language") setWarning(t("ugc.abusiveText"));
        else setWarning(t("messages.sendFailed"));
      },
    });
  };

  const backHeader = (
    <View style={styles.header}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("common.back")}
        onPress={() => (router.canGoBack() ? router.back() : router.replace("/pro-messages"))}
        style={styles.back}
      >
        {i18n.language.startsWith("ar") ? (
          <ArrowRight size={22} color={colors.foreground} />
        ) : (
          <ArrowLeft size={22} color={colors.foreground} />
        )}
      </Pressable>
      <Text weight="bold" size="h2" style={{ flex: 1 }}>
        {t("bookingChat.title")}
      </Text>
    </View>
  );

  return (
    <SafeAreaView style={styles.flex} edges={["top", "bottom"]}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
      >
        <Stack.Screen options={{ headerShown: false }} />
        {conv.isLoading || msgs.isLoading ? (
          <>
            {backHeader}
            <ChatThreadSkeleton />
          </>
        ) : readFailed(conv) || readFailed(msgs) ? (
          <View style={{ gap: space.md }}>
            {backHeader}
            <View style={{ margin: space.lg }}>
              <QueryState query={combineQueries([conv, msgs])} />
            </View>
          </View>
        ) : !conv.data ? (
          <View style={{ gap: space.md }}>
            {backHeader}
            <View style={[ui.card, { margin: space.lg }]}>
              <Text weight="heavy">{t("customerChat.unavailable")}</Text>
              <Text tone="muted">{t("bookingChat.unavailableBodyProvider")}</Text>
              <Button
                variant="secondary"
                label={t("bookingChat.backToMessages")}
                onPress={() => router.replace("/pro-messages")}
              />
            </View>
          </View>
        ) : (
          <>
            <View style={styles.header}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("common.back")}
                onPress={() => router.back()}
                style={styles.back}
              >
                {i18n.language.startsWith("ar") ? (
                  <ArrowRight size={22} color={colors.foreground} />
                ) : (
                  <ArrowLeft size={22} color={colors.foreground} />
                )}
              </Pressable>
              <Avatar raw={otherAvatar} avatarStyle={otherAvatarStyle} name={otherName} size={44} />
              <View style={styles.headerText}>
                <Text weight="heavy" size="lg">
                  {otherName}
                </Text>
                <Text tone="muted" size="sm">
                  {t("messages.chatNotice")}
                </Text>
              </View>
              {conv.data ? (
                <ChatThreadSafetyMenu conversationId={conv.data.id} afterBlockTo="/pro-messages" />
              ) : null}
            </View>
            <View style={styles.notice}>
              <ShieldCheck size={14} color={colors.success} />
              <Text size="sm">{t("messages.stayInApp")}</Text>
            </View>
            <FlatList
              ref={list}
              testID="pro-chat-thread"
              onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
              data={msgs.data ?? []}
              keyExtractor={(item) => item.id}
              contentContainerStyle={[styles.thread, { paddingBottom: space.xxxl + insets.bottom }]}
              renderItem={({ item }) => (
                <MessageBubble
                  message={item}
                  mine={!!meId && item.sender_id === meId}
                  otherAvatar={otherAvatar}
                  otherAvatarStyle={otherAvatarStyle}
                  otherName={otherName}
                  onReport={
                    item.message_type === "text" && item.sender_id !== meId
                      ? () => setReportMessageId(item.id)
                      : undefined
                  }
                />
              )}
              ListEmptyComponent={
                <View style={styles.emptyThread}>
                  <Text tone="muted">{t("bookingChat.emptyTitle")}</Text>
                </View>
              }
            />
            {showComposer ? (
              <ChatComposer
                value={draft}
                onChangeText={setDraft}
                onSend={handleSend}
                pending={send.isPending}
                warning={warning}
                onClearWarning={() => setWarning(null)}
              />
            ) : phase === "readonly" ? (
              <ChatClosedFooter testID="provider-chat-closed" />
            ) : phase === "disputed" || phase === "unavailable" ? (
              <ChatPhaseNote phase={phase} testID="provider-chat-phase-note" />
            ) : null}
          </>
        )}
      </KeyboardAvoidingView>
      {conv.data && reportMessageId ? (
        <UgcReportSheet
          visible
          subjectType="chat_message"
          conversationId={conv.data.id}
          messageId={reportMessageId}
          onClose={() => setReportMessageId(null)}
        />
      ) : null}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.xl,
    paddingVertical: space.md,
    backgroundColor: colors.background,
    minHeight: 56,
  },
  back: {
    width: 44,
    height: 44,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  headerText: { flex: 1, gap: space.xs },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    marginTop: space.lg,
    alignSelf: "center",
    borderRadius: 999,
    backgroundColor: colors.chatPresenceNotice,
  },
  thread: { paddingHorizontal: space.md, paddingVertical: space.lg, gap: space.xs },
  emptyThread: { alignItems: "center", paddingVertical: space.xxl },
});
