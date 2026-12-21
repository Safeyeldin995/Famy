/**
 * Page-head copy for the legal pages. Kept apart from legalContent.ts so the route
 * files (whose head() runs in the app's main chunk) do not pull the full legal text
 * into the first load of every page.
 */

/** Titles and descriptions used in the page head (Arabic is the default language). */
export const LEGAL_HEAD = {
  privacy: {
    ar: {
      title: "سياسة الخصوصية | فامي",
      description: "اعرف ما البيانات التي تجمعها فامي ولماذا، ومن يعالجها، وكيف تحذف حسابك",
    },
    en: {
      title: "Privacy Policy | Famy",
      description:
        "What data Famy collects and why, who processes it, and how to delete your account.",
    },
  },
  terms: {
    ar: {
      title: "الشروط والأحكام | فامي",
      description:
        "شروط استخدام فامي: الحجز والإلغاء والاسترداد ومسؤوليات مقدمي الخدمة وقاعدة السلامة",
    },
    en: {
      title: "Terms and Conditions | Famy",
      description:
        "Terms for using Famy: bookings, cancellation and refunds, provider responsibilities and the safety rule.",
    },
  },
  "data-deletion": {
    ar: {
      title: "حذف البيانات | فامي",
      description: "خطوات حذف حسابك وبياناتك من فامي، وما الذي يحذف وما الذي يبقى",
    },
    en: {
      title: "Data Deletion | Famy",
      description:
        "How to delete your Famy account and data, and what is deleted and what is kept.",
    },
  },
} as const;
