export type AdminTone = "brand" | "success" | "warning" | "danger" | "neutral" | "info";

const TONE_CLASS: Record<AdminTone, string> = {
  brand: "bg-brand/10 text-brand",
  success: "bg-mint/20 text-success",
  warning: "bg-amber-100 text-amber-800",
  danger: "bg-destructive/10 text-destructive",
  neutral: "bg-muted text-muted-foreground",
  info: "bg-sky-100 text-sky-800",
};

export function adminToneClass(tone: AdminTone) {
  return TONE_CLASS[tone];
}

/**
 * One colour rule for every admin status (#771): amber = waiting for someone,
 * pink = happening now, green = finished and fine, red = a problem, grey =
 * neutral or ended quietly. The word is always shown next to the colour.
 */
export function statusToTone(status: string): AdminTone {
  const s = status.toLowerCase();
  if (
    [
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
    ].includes(s)
  ) {
    return "success";
  }
  if (
    [
      "pending",
      "pending_review",
      "submitted",
      "under_review",
      "scheduled",
      "open",
      "unpaid",
      "completion_requested",
      "awaiting_receipt",
    ].includes(s)
  ) {
    return "warning";
  }
  if (["rejected", "failed", "suspended", "no_show", "disputed", "dead"].includes(s)) {
    return "danger";
  }
  if (["confirmed", "in_progress", "on_the_way", "arrived", "arrival_confirmed"].includes(s)) {
    return "brand";
  }
  return "neutral";
}
