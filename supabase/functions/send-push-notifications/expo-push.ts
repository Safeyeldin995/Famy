export const EXPO_PUSH_URL = "https://exp.host/--/api/v2/push/send";
export const EXPO_RECEIPTS_URL = "https://exp.host/--/api/v2/push/getReceipts";
/** Expo keeps receipts ~24h; reading them earlier than ~15 min is unreliable. */
export const RECEIPT_MIN_AGE_MINUTES = 15;
export const RECEIPT_GIVE_UP_HOURS = 24;
export const EXPO_BATCH_SIZE = 100;

export type ExpoPushMessage = {
  to: string;
  title: string;
  body: string;
  sound: "default";
  priority: "high";
  channelId: "default";
  data: { deepLink: string; tag: string; recipient: string };
};

export type ExpoTicket =
  | { status: "ok"; id?: string }
  | { status: "error"; message?: string; details?: { error?: string } };

export type ExpoPushResponse = { data?: ExpoTicket[] };

export function chunkExpoMessages(messages: ExpoPushMessage[]): ExpoPushMessage[][] {
  const batches: ExpoPushMessage[][] = [];
  for (let i = 0; i < messages.length; i += EXPO_BATCH_SIZE) {
    batches.push(messages.slice(i, i + EXPO_BATCH_SIZE));
  }
  return batches;
}

export function buildExpoPushMessages(
  tokens: string[],
  title: string,
  body: string,
  deepLink: string,
  tag: string,
  recipient: string,
): ExpoPushMessage[] {
  return tokens.map((to) => ({
    to,
    title,
    body,
    sound: "default" as const,
    priority: "high" as const,
    // Must match the channel the app creates (mobile/src/lib/push.tsx).
    channelId: "default" as const,
    // The app opens the page only for this account: phones are shared.
    data: { deepLink, tag, recipient },
  }));
}

export function expoTicketsNeedingExpiry(tickets: ExpoTicket[], tokens: string[]): string[] {
  const expired: string[] = [];
  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i];
    const token = tokens[i];
    if (!token || !ticket || ticket.status !== "error") continue;
    if (ticket.details?.error === "DeviceNotRegistered") expired.push(token);
  }
  return expired;
}

/** Pairs each ok ticket's receipt id with the token it was sent to. */
export function ticketIdsWithTokens(
  tickets: ExpoTicket[],
  tokens: string[],
): { ticketId: string; token: string }[] {
  const out: { ticketId: string; token: string }[] = [];
  for (let i = 0; i < tickets.length; i++) {
    const ticket = tickets[i];
    const token = tokens[i];
    if (!ticket || !token || ticket.status !== "ok" || !ticket.id) continue;
    out.push({ ticketId: ticket.id, token });
  }
  return out;
}

export type ExpoReceipt = { status: "ok" } | { status: "error"; message?: string; details?: { error?: string } };
export type ExpoReceiptsResponse = { data?: Record<string, ExpoReceipt> };

/** Error code to store for a receipt; never the free-text message. */
export function receiptErrorCode(receipt: ExpoReceipt): string | null {
  if (receipt.status !== "error") return null;
  const code = receipt.details?.error;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,60}$/.test(code) ? code : "unknown";
}

/** Error code from a send ticket (e.g. DeviceNotRegistered, InvalidCredentials). */
export function ticketErrorCode(ticket: ExpoTicket): string | null {
  if (ticket.status !== "error") return null;
  const code = ticket.details?.error;
  return typeof code === "string" && /^[A-Za-z0-9_]{1,60}$/.test(code) ? code : "delivery_error";
}
