import {
  buildExpoPushMessages,
  chunkExpoMessages,
  expoTicketsNeedingExpiry,
  EXPO_BATCH_SIZE,
  receiptErrorCode,
  ticketErrorCode,
  ticketIdsWithTokens,
} from "./expo-push.ts";

function assertEquals<T>(actual: T, expected: T, label: string) {
  const a = JSON.stringify(actual);
  const e = JSON.stringify(expected);
  if (a !== e) throw new Error(`${label}: expected ${e}, got ${a}`);
}

const sample = buildExpoPushMessages(
  ["ExponentPushToken[a]", "ExponentPushToken[b]"],
  "Title",
  "Body",
  "/booking/x",
  "notif-1",
  "user-1",
);
assertEquals(sample.length, 2, "message count");
assertEquals(sample[0]?.sound, "default", "sound");
assertEquals(sample[0]?.data, { deepLink: "/booking/x", tag: "notif-1", recipient: "user-1" }, "data");

const many = Array.from({ length: EXPO_BATCH_SIZE + 3 }, (_, i) => ({
  to: `ExponentPushToken[${i}]`,
  title: "T",
  body: "B",
  sound: "default" as const,
  priority: "high" as const,
  channelId: "default" as const,
  data: { deepLink: "/", tag: "t", recipient: "user-1" },
}));
assertEquals(chunkExpoMessages(many).length, 2, "batch count");
assertEquals(chunkExpoMessages(many)[0]?.length, EXPO_BATCH_SIZE, "first batch size");

const expired = expoTicketsNeedingExpiry(
  [
    { status: "ok" },
    { status: "error", details: { error: "DeviceNotRegistered" } },
    { status: "error", details: { error: "MessageTooBig" } },
  ],
  ["tok-a", "tok-b", "tok-c"],
);
assertEquals(expired, ["tok-b"], "expired tokens");

assertEquals(sample[0]?.channelId, "default", "android channel");
assertEquals(sample[0]?.priority, "high", "priority");

assertEquals(
  ticketIdsWithTokens(
    [{ status: "ok", id: "r1" }, { status: "error", details: { error: "DeviceNotRegistered" } }, { status: "ok" }],
    ["tok-a", "tok-b", "tok-c"],
  ),
  [{ ticketId: "r1", token: "tok-a" }],
  "ticket ids paired with tokens",
);
assertEquals(receiptErrorCode({ status: "ok" }), null, "ok receipt has no error");
assertEquals(
  receiptErrorCode({ status: "error", details: { error: "InvalidCredentials" } }),
  "InvalidCredentials",
  "receipt error code",
);
assertEquals(
  receiptErrorCode({ status: "error", message: "secret <b>text</b>", details: { error: "bad code!" } }),
  "unknown",
  "unsafe receipt code is not stored",
);
assertEquals(ticketErrorCode({ status: "error", details: { error: "MessageRateExceeded" } }), "MessageRateExceeded", "ticket code");
assertEquals(ticketErrorCode({ status: "error" }), "delivery_error", "ticket without code");

console.log("PASS: expo-push unit tests");
