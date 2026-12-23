// Deterministic local CI identities. They exist only in the throwaway Supabase
// stack started inside the CI runner; none of them is a real person or number.
// Phone numbers use the 0100 000 0xxx range so they read as test data.

export const LOCAL_CI_PASSWORD = "Famy-local-ci-2026!";

/** 01000000101 → phone-201000000101@famio.local (same rule as authEmailForPhone). */
export function aliasEmailForLocalPhone(localPhone) {
  const digits = String(localPhone).replace(/\D/g, "").replace(/^0/, "");
  return `phone-20${digits}@famio.local`;
}

/** Account and support numbers typed by hand in the local specs; never generated. */
const TYPED_TEST_PHONES = new Set(["01008887766", "01012345678"]);
/** Playwright's parallel index 0 to 6 gives a leading digit 1 to 7. */
const MAX_WORKER = 6;
const TICK_MS = 10;
const RANGE = 1_000_000;

/**
 * Makes a generator of test numbers "<prefix>Wnnnnnn" that never repeats within a run.
 *
 * - W is 1 + the Playwright worker slot, so parallel workers never meet. 23 Dec 2026: two
 *   sweep workers made an account in the same millisecond and drew the same number.
 * - nnnnnn starts at the clock when the process starts, in 10 ms ticks, and then only counts
 *   up. A worker restarted in the same slot starts at a later tick, past everything the first
 *   one used, as long as accounts are made less often than one every 10 ms (each takes
 *   several requests). The range comes round after 10,000 seconds, 2 h 46 min.
 * - The fixed identities below live in 0100 000 0xxx: on 22 Dec 2026 a number made from the
 *   clock was the seeded English tutor's, and the whole E2E job failed. A leading digit of 1
 *   to 7 keeps clear of them.
 *
 * Each caller uses its own prefix.
 *
 * @param {{ worker?: number, now?: number }} [options] tests pass both
 * @returns {(prefix: string) => string} takes four digits, e.g. "0100"
 */
export function testPhoneGenerator({
  worker = Number(process.env.TEST_PARALLEL_INDEX ?? 0),
  now = Date.now(),
} = {}) {
  if (!Number.isInteger(worker) || worker < 0 || worker > MAX_WORKER) {
    throw new Error(`no test phone range for worker ${worker} (0 to ${MAX_WORKER})`);
  }
  let next = Math.floor(now / TICK_MS);
  return (prefix) => {
    if (!/^01[0125]\d$/.test(prefix)) throw new Error(`bad test phone prefix ${prefix}`);
    for (;;) {
      const phone = `${prefix}${(1 + worker) * RANGE + (next++ % RANGE)}`;
      if (!TYPED_TEST_PHONES.has(phone)) return phone;
    }
  };
}

/** This process's generator, made on first use. @type {((prefix: string) => string) | undefined} */
let processGenerator;

/** The next number for an account this process creates. @param {string} prefix */
export function generatedTestPhone(prefix) {
  processGenerator ??= testPhoneGenerator();
  return processGenerator(prefix);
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
