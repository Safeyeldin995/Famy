/**
 * When the customer may press "cancel" (issues 741, 750). The fee must be known before
 * confirming: a slow or failed fee lookup never lets a paid booking be cancelled blind.
 */
export type CancelFeeState = "free" | "loading" | "error" | "known";

export function cancelFeeState(input: {
  status: string;
  feeLoading: boolean;
  feeError: boolean;
  feeLoaded: boolean;
}): CancelFeeState {
  // A pending request has no fee: nothing to wait for.
  if (input.status === "pending") return "free";
  if (input.feeError) return "error";
  if (input.feeLoading || !input.feeLoaded) return "loading";
  return "known";
}

export type CancelBlockReason = "fee" | "reason" | "note" | null;

export function cancelBlockReason(input: {
  feeState: CancelFeeState;
  reasonSelected: boolean;
  requiresNote: boolean;
  note: string;
}): CancelBlockReason {
  if (input.feeState === "loading" || input.feeState === "error") return "fee";
  if (!input.reasonSelected) return "reason";
  if (input.requiresNote && !input.note.trim()) return "note";
  return null;
}
