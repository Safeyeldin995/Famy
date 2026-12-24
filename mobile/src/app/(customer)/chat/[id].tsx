import { readFailed } from "@shared/query/readPolicy";
import { useEffect, useRef, useState } from "react";
import { FlatList, Platform, Pressable, StyleSheet, View } from "react-native";
import { KeyboardAvoidingView } from "react-native-keyboard-controller";
import { Stack, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { ShieldCheck } from "lucide-react-native";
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
import { CustomerPageHeader } from "@/ui/CustomerPageHeader";
import { ChatComposer } from "@/ui/chat/ChatComposer";
import { MessageBubble } from "@/ui/chat/MessageBubble";
import { combineQueries } from "@/ui/combineQueries";
import { QueryState, ui } from "@/ui/Page";
import { Text } from "@/ui/Text";
import { colors, shadow, space } from "@/ui/theme";
import { ChatThreadSkeleton } from "@/ui/Skeleton";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ChatThreadSafetyMenu } from "@/ui/ugc/ChatThreadSafetyMenu";
import { UgcReportSheet } from "@/ui/ugc/UgcReportSheet";

export default function ChatScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, i18n } = useTranslation();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList>(null);
  const [draft, setDraft] = useState("");
  const { session } = useSession();
  const meId = session?.user.id ?? null;
  const conv = useConversation(id);
  const msgs = useMessages(id);
  const send = useSendMessage(id);
  const markRead = useMarkBookingMessagesRead();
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

  return (
    <KeyboardAvoidingView
      style={[styles.flex, { paddingTop: insets.top, paddingBottom: insets.bottom }]}
      behavior={Platform.OS === "ios" ? "padding" : undefined}
      keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
    >
      <Stack.Screen options={{ headerShown: false }} />
      <CustomerPageHeader
        title={otherName}
        subtitle={t("messages.chatNotice")}
        backTo="/messages"
        right={
          <View style={{ flexDirection: "row", alignItems: "center" }}>
            {conv.data ? (
              <ChatThreadSafetyMenu conversationId={conv.data.id} afterBlockTo="/messages" />
            ) : null}
            <Avatar
              raw={otherAvatar}
              avatarStyle={otherAvatarStyle}
              name={otherName}
              size={44}
              round
            />
          </View>
        }
      />
      {conv.isLoading || msgs.isLoading ? (
        <ChatThreadSkeleton />
      ) : readFailed(conv) || readFailed(msgs) ? (
        <View style={{ margin: space.lg }}>
          <QueryState query={combineQueries([conv, msgs])} />
        </View>
      ) : !conv.data ? (
        <View style={[ui.card, { margin: space.lg }]}>
          <Text weight="heavy">{t("customerChat.unavailable")}</Text>
          <Text tone="muted">{t("bookingChat.unavailableBody")}</Text>
        </View>
      ) : (
        <>
          <FlatList
            ref={list}
            testID="chat-thread"
            style={{ backgroundColor: colors.background }}
            onContentSizeChange={() => list.current?.scrollToEnd({ animated: true })}
            ListHeaderComponent={
              <View style={styles.notice}>
                <ShieldCheck size={12} color={colors.success} />
                <Text size="xs">{t("messages.stayInApp")}</Text>
              </View>
            }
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
                customer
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
              multiline={false}
            />
          ) : phase === "readonly" ? (
            <ChatClosedFooter testID="customer-chat-closed" />
          ) : phase === "disputed" || phase === "unavailable" ? (
            <ChatPhaseNote phase={phase} testID="customer-chat-phase-note" />
          ) : null}
        </>
      )}
      {conv.data && reportMessageId ? (
        <UgcReportSheet
          visible
          subjectType="chat_message"
          conversationId={conv.data.id}
          messageId={reportMessageId}
          onClose={() => setReportMessageId(null)}
        />
      ) : null}
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: colors.background },
  center: { flex: 1, alignItems: "center", justifyContent: "center", gap: space.md },
  header: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    paddingHorizontal: space.lg,
    paddingVertical: space.md,
    backgroundColor: colors.surface,
    ...shadow.card,
  },
  headerText: { flex: 1, gap: space.xs },
  notice: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: space.xs,
    paddingVertical: space.sm,
    paddingHorizontal: space.md,
    marginVertical: space.md,
    alignSelf: "center",
    borderRadius: 999,
    backgroundColor: colors.chatPresenceNotice,
  },
  thread: { paddingHorizontal: space.md, paddingVertical: space.lg, gap: space.xs },
  emptyThread: { alignItems: "center", paddingVertical: space.xxl },
});
