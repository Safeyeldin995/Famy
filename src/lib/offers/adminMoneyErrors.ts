/**
 * #614: the reason an admin money action was refused, as an i18n key, instead
 * of the generic «حصل خطأ». Covers the guarantee review and the Paymob resolve.
 */
export function adminMoneyErrorKey(message: string | null | undefined): string {
  const m = message ?? "";
  if (/CARD_OVERPAY_OUTSTANDING/.test(m)) return "admin.paymentSituation.overpayBlocksResolve";
  if (/GUARANTEE_ALREADY_DECIDED/.test(m)) return "firstLessonGuarantee.review.errors.alreadyDecided";
  if (/GUARANTEE_BLOCKED:card_refund_unknown/.test(m)) {
    return "firstLessonGuarantee.review.errors.cardRefundUnknown";
  }
  if (/GUARANTEE_BLOCKED:money_flag_open/.test(m)) {
    return "firstLessonGuarantee.review.errors.moneyFlagOpen";
  }
  if (/GUARANTEE_BLOCKED:nothing_left/.test(m)) {
    return "firstLessonGuarantee.review.errors.nothingLeft";
  }
  if (/GUARANTEE_FLAG_NOT_FOUND/.test(m)) return "firstLessonGuarantee.review.errors.flagGone";
  if (/REASON_REQUIRED|NOTE_REQUIRED|note is required/i.test(m)) {
    return "firstLessonGuarantee.review.errors.noteRequired";
  }
  return "adminOps.actionError";
}
