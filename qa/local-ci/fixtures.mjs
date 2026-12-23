// Deterministic local CI identities. They exist only in the throwaway Supabase
// stack started inside the CI runner; none of them is a real person or number.
// Phone numbers use the 0100 000 0xxx range so they read as test data.

export const LOCAL_CI_PASSWORD = "Famy-local-ci-2026!";

/**
 * A run-unique test number "<prefix>Wxxxxxx" for accounts a test creates; W is 1 + the
 * Playwright worker.
 *
 * The fixed identities below live in 0100 000 0xxx. A generated number must never land
 * there: on 22 Dec 2026 the student in 02-email-auth drew 01000000202 (the clock ended in
 * ...0202), which is the seeded English tutor's number, so the phone step was refused
 * and the whole E2E job failed. The leading W of the 7-digit tail keeps every generated
 * number at 0xxx 1000000 or above, out of that block, and below 0xxx 8000000, away from
 * hand-written numbers such as 01008887766. Each caller uses its own prefix so two
 * generators never meet.
 *
 * Parallel workers each have their own counter from 1, so clock and counter alone are not
 * enough: on 23 Dec 2026 two workers of the visual sweep made an account in the same
 * millisecond and drew the same number.
 *
 * @param {string} prefix four digits, e.g. "0100"
 * @param {number} [counter] call counter, for several numbers in the same millisecond
 * @param {number} [now] clock in ms (tests pass it)
 * @param {number} [worker] Playwright's parallel index, 0 to 6; 0 outside Playwright
 */
export function generatedTestPhone(prefix, counter = 0, now = Date.now(), worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0)) {
  if (!/^01[0125]\d$/.test(prefix)) throw new Error(`bad test phone prefix ${prefix}`);
  if (!Number.isInteger(worker) || worker < 0 || worker > 6) {
    throw new Error(`no test phone range for worker ${worker} (0 to 6)`);
  }
  const tail = (1 + worker) * 1_000_000 + (now % 100_000) * 10 + (counter % 10);
  return `${prefix}${tail}`;
}

/** Prefix of each generator, one per caller (see generatedTestPhone). */
export const TEST_PHONE_PREFIX = {
  journeyAccount: "0100",
  journeyCustomer: "0101",
  localCiStudent: "0102",
  sweepSignUp: "0103",
};

export const LOCAL_CI_USERS = {
  admin: {
    email: "admin@famy-local-ci.test",
    fullName: "أدمن التجربة",
    signupRole: "customer",
  },
  customer: {
    email: "parent@famy-local-ci.test",
    fullName: "منى التجربة",
    signupRole: "customer",
    phone: "01000000101",
    dateOfBirth: "1986-04-10",
  },
  // A parent who never entered their own birth date (most parents who sign up
  // only to book for a child).
  parentNoDob: {
    email: "parent2@famy-local-ci.test",
    fullName: "هالة التجربة",
    signupRole: "customer",
    phone: "01000000102",
  },
  tutor: {
    email: "tutor@famy-local-ci.test",
    fullName: "كريم المدرس",
    signupRole: "provider",
    phone: "01000000201",
  },
  // Teaches English online to kids only (languages, 29 Nov 2026).
  langTutor: {
    email: "lang-tutor@famy-local-ci.test",
    fullName: "سارة مدرسة الإنجليزي",
    signupRole: "provider",
    phone: "01000000202",
  },
};

export const LOCAL_CI_CHILD = {
  fullName: "يوسف التجربة",
  firstName: "يوسف",
  dateOfBirth: "2013-03-01",
  curriculumCode: "eg_national_lang",
  levelCode: "g7",
};

export const LOCAL_CI_SECOND_CHILD = {
  fullName: "ليلى التجربة",
  firstName: "ليلى",
  dateOfBirth: "2012-09-15",
};

export const LOCAL_CI_TUTORING = {
  serviceSlug: "school-subject-tutoring",
  subjectCode: "math",
  durationMin: 60,
  inPersonPrice: 400,
  onlinePrice: 300,
};

export const LOCAL_CI_LANGUAGES = {
  serviceSlug: "language-learning",
  subjectCode: "lang_english",
  levelCode: "skill_beginner",
  audience: "kids",
  durationMin: 60,
  onlinePrice: 250,
};

export const LOCAL_CI_PROMO = {
  code: "ONLINE10",
  percent: 10,
};

export const LOCAL_CI_WALLET_CREDIT = 2000;

/** Files written by the seed for the Playwright run (gitignored under qa/.auth/). */
export const LOCAL_CI_STATE_DIR = "qa/.auth/local-ci";

// ---------------------------------------------------------------------------
// Emulator-only extras (qa/local-ci/emulator-seed.mjs). Never used by the web
// Playwright journeys, so those keep their exact provider and booking counts.
// ---------------------------------------------------------------------------
export const LOCAL_CI_EMULATOR_USERS = {
  quranTutor: {
    email: "quran-tutor@famy-local-ci.test",
    fullName: "أمل المحفظة",
    signupRole: "provider",
    phone: "01000000203",
  },
  musicTutor: {
    email: "music-tutor@famy-local-ci.test",
    fullName: "مازن مدرس البيانو",
    signupRole: "provider",
    phone: "01000000204",
  },
  sitter: {
    email: "sitter@famy-local-ci.test",
    fullName: "نهى الجليسة",
    signupRole: "provider",
    phone: "01000000205",
  },
  nurse: {
    email: "nurse@famy-local-ci.test",
    fullName: "سناء الممرضة",
    signupRole: "provider",
    phone: "01000000206",
  },
  // Signed up as a provider but never applied: opens the apply flow (26-provider-apply).
  applicant: {
    email: "applicant@famy-local-ci.test",
    fullName: "منى المتقدمة",
    signupRole: "provider",
    phone: "01000000207",
  },
};

/** Two young children of the emulator customer, for the babysitting flow. */
export const LOCAL_CI_EMULATOR_CHILDREN = [
  { fullName: "سلمى التجربة", relationship: "daughter", dateOfBirth: "2022-05-10" },
  { fullName: "آدم التجربة", relationship: "son", dateOfBirth: "2024-08-20" },
];

/** Elder family member for the elder-care Maestro journey. */
export const LOCAL_CI_EMULATOR_ELDER = {
  fullName: "والد التجربة",
  relationship: "father",
  dateOfBirth: "1950-03-15",
};

export const LOCAL_CI_EMULATOR_AREA = {
  nameEn: "Sheikh Zayed",
  nameAr: "الشيخ زايد",
  lat: 30.03,
  lng: 30.98,
};

export const LOCAL_CI_EMULATOR_PRICES = {
  quranInPerson: 300,
  quranOnline: 250,
  musicInPerson: 350,
  sitterHourly: 200,
  sitterExtraChild: 50,
  sitterMaxChildren: 3,
  nurseHourly: 280,
};
