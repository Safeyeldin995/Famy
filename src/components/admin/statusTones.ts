/**
 * The one tone map for every admin status (#771): ok = finished or on track,
 * waiting = someone has to act, problem = something went wrong, neutral =
 * ended quietly, money-due = money Famy still has to move. The word is always
 * shown next to the colour.
 */
export type AdminTone = "ok" | "waiting" | "problem" | "neutral" | "money-due";

const TONE_CLASS: Record<AdminTone, string> = {
  ok: "bg-[#e5f5ec] text-[#14734a]",
  waiting: "bg-[#fff4dc] text-[#8a5600]",
  problem: "bg-[#fdecea] text-[#b3261e]",
  neutral: "bg-[#efe9ec] text-[#5b4e56]",
  "money-due": "bg-[#ffe3ef] text-[#a8094f]",
};

export function adminToneClass(tone: AdminTone) {
  return TONE_CLASS[tone];
}

const STATUS_TONE: Record<Exclude<AdminTone, "neutral">, readonly string[]> = {
  ok: [
    "completed",
    "captured",
    "approved",
    "active",
    "verified",
    "passed",
    "resolved",
    "eligible",
    "delivered",
    "sent",
    "confirmed",
    "in_progress",
    "on_the_way",
    "arrived",
    "arrival_confirmed",
  ],
  waiting: [
    "pending",
    "pending_review",
    "submitted",
    "under_review",
    "scheduled",
    "open",
    "unpaid",
    "completion_requested",
    "awaiting_receipt",
  ],
  problem: ["rejected", "failed", "suspended", "no_show", "disputed", "dead"],
  "money-due": ["refund_due"],
};

export function statusToTone(status: string): AdminTone {
  const s = status.toLowerCase();
  const found = (Object.keys(STATUS_TONE) as (keyof typeof STATUS_TONE)[]).find((tone) =>
    STATUS_TONE[tone].includes(s),
  );
  return found ?? "neutral";
}
