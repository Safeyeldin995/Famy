import { normalizeWebPathname } from "./webSurface";

/** Product Owner v1: all online-lesson web UX lives under this prefix. */
export const ONLINE_WEB_PREFIX = "/online";

export const ONLINE_WEB_WALLET_TERMS_AR =
  "يمكنك استخدام رصيدك في أي حجز قادم على فامي";

/** Planned v1 routes (#398, aligned with PO decisions on #397). */
export const ONLINE_WEB_ROUTE_IDS = {
  home: `${ONLINE_WEB_PREFIX}`,
  login: `${ONLINE_WEB_PREFIX}/login`,
  signup: `${ONLINE_WEB_PREFIX}/signup`,
  completeProfile: `${ONLINE_WEB_PREFIX}/complete-profile`,
  forgotPassword: `${ONLINE_WEB_PREFIX}/forgot-password`,
  /** Phone-account password reset: code by SMS, then `/online/otp` → `/online/set-password`. */
  forgotPhone: `${ONLINE_WEB_PREFIX}/forgot-phone`,
  resetPassword: `${ONLINE_WEB_PREFIX}/reset-password`,
  otp: `${ONLINE_WEB_PREFIX}/otp`,
  setPassword: `${ONLINE_WEB_PREFIX}/set-password`,
  authCallback: `${ONLINE_WEB_PREFIX}/auth/callback`,
  wallet: `${ONLINE_WEB_PREFIX}/wallet`,
  tutors: `${ONLINE_WEB_PREFIX}/tutors`,
  students: `${ONLINE_WEB_PREFIX}/students`,
  lessons: `${ONLINE_WEB_PREFIX}/lessons`,
  providerRequests: `${ONLINE_WEB_PREFIX}/provider/requests`,
  providerLessons: `${ONLINE_WEB_PREFIX}/provider/lessons`,
  providerSettings: `${ONLINE_WEB_PREFIX}/provider/settings`,
} as const;

export function onlineWebLessonPath(bookingId: string): string {
  return `${ONLINE_WEB_ROUTE_IDS.lessons}/${bookingId}`;
}

/** «تقدم {name}»: a child (family member) id, a linked student's id, or `me`. */
export function onlineWebStudentProgressPath(learnerId: string | null): string {
  return `${ONLINE_WEB_ROUTE_IDS.students}/${learnerId ?? "me"}`;
}

export function onlineWebLessonRoomPath(bookingId: string): string {
  return `${onlineWebLessonPath(bookingId)}/room`;
}

export function onlineWebTutorRequestPath(providerId: string): string {
  return `${ONLINE_WEB_ROUTE_IDS.tutors}/${providerId}/request`;
}

export function isOnlineWebSurfacePath(pathname: string): boolean {
  const path = normalizeWebPathname(pathname);
  return path === ONLINE_WEB_PREFIX || path.startsWith(`${ONLINE_WEB_PREFIX}/`);
}