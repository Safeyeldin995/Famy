/**
 * Public legal pages: /privacy, /terms and /data-deletion.
 *
 * Every statement here describes what Famy does today (checked against the code and the
 * database migrations). Items the Product Owner must still decide are marked with the
 * placeholders below; do not replace them with invented values.
 */

/** Operator: the service name only; no company form or person is named (Product Owner decision). */
export const LEGAL_TBD_AR = "فامي (Famy)";
export const LEGAL_TBD_EN = "Famy";
/** Public contact email on famyeg.com (Product Owner decision). */
export const LEGAL_EMAIL_AR = "support@famyeg.com";
export const LEGAL_EMAIL_EN = "support@famyeg.com";

/** Last update date shown on the data deletion page. */
export const LEGAL_UPDATED_AR = "21 ديسمبر 2026";
export const LEGAL_UPDATED_EN = "21 December 2026";
/** Last update date shown on the terms page. */
export const TERMS_UPDATED_AR = "24 ديسمبر 2026";
export const TERMS_UPDATED_EN = "24 December 2026";
/** Last update date shown on the privacy page. */
export const PRIVACY_UPDATED_AR = "24 ديسمبر 2026";
export const PRIVACY_UPDATED_EN = "24 December 2026";

export type LegalSection = {
  heading: string;
  paragraphs?: string[];
  items?: string[];
};

export type LegalLanguageDoc = {
  title: string;
  /** Short line under the title. */
  lead: string;
  updatedLabel: string;
  updated: string;
  sections: LegalSection[];
};

export type LegalDoc = { ar: LegalLanguageDoc; en: LegalLanguageDoc };

export type LegalPageKey = "privacy" | "terms" | "data-deletion";

const operatorAr = `مشغل الخدمة: ${LEGAL_TBD_AR}`;
const operatorEn = `Operator: ${LEGAL_TBD_EN}`;

export const PRIVACY_DOC: LegalDoc = {
  ar: {
    title: "سياسة الخصوصية",
    lead: "نشرح هنا ما نجمعه من بيانات في فامي، ولماذا نجمعها، ومن يعالجها، وكيف تتحكم فيها",
    updatedLabel: "آخر تحديث",
    updated: PRIVACY_UPDATED_AR,
    sections: [
      {
        heading: "1. من نحن",
        paragraphs: [
          "فامي منصة تربط العائلات بمقدمي خدمات مستقلين: جليسات أطفال، ومحفظي قرآن، ومدرسي لغات وموسيقى ومواد دراسية، ومرافقين لكبار السن، في المنزل أو أونلاين. تنطبق هذه السياسة على الموقع famyeg.com وعلى تطبيق فامي",
          operatorAr,
          `للتواصل بشأن الخصوصية: ${LEGAL_EMAIL_AR}`,
        ],
      },
      {
        heading: "2. البيانات التي نجمعها",
        items: [
          "الحساب: الاسم، ورقم الهاتف (نتحقق منه برسالة نصية)، والبريد الإلكتروني، وتاريخ الميلاد، والنوع، وصورة الملف الشخصي. عند الدخول بحساب جوجل أو أبل أو فيسبوك نستلم منه الاسم والبريد الإلكتروني حسب ما تسمح به",
          "العناوين: العناوين التي تحفظها وتفاصيل الوصول إليها، وموقعها على الخريطة عند اختيارك لها",
          "الأسرة: بيانات الأطفال وأفراد الأسرة الذين تحجز لهم، مثل الاسم وتاريخ الميلاد والنوع والمرحلة الدراسية. ويمكنك إضافة اسم شخص للطوارئ ورقم هاتفه",
          "الصحة: الحساسية والملاحظات الطبية للطفل أو لأي فرد من الأسرة إذا أضفتها. ولكبير السن أيضا الأمراض المزمنة والأدوية والحركة واسم الطبيب ورقم هاتفه. وفي زيارة رعاية كبير السن يسجل مقدم الرعاية حالته العامة والأدوية التي أخذها وقياسات مثل ضغط الدم والسكر والحرارة والنبض. هذه بيانات حساسة (البند 3)",
          "مقدمو الخدمة: بطاقة الرقم القومي والشهادات والمستندات المطلوبة للتسجيل، ونبذة عن مقدم الخدمة وخبراته، واسم من يمكننا سؤاله عن عمله ورقم هاتفه وصلته به، والحساب الذي يستلم عليه أرباحه: حساب بنكي أو محفظة هاتف أو إنستاباي",
          "الحجوزات: الخدمة والموعد والعنوان والملاحظات، والرسائل بين العميل ومقدم الخدمة، والتقييمات، وتقارير الحصص",
          "المدفوعات: سجلات الدفع والمحفظة والاسترداد والرسوم. تتم معالجة البطاقات لدى باي موب، ولا تحفظ فامي أرقام البطاقات",
          "الجهاز: رمز الإشعارات الخاص بجهازك، ومعرف عشوائي لنسخة التطبيق على جهازك، وإحصاءات استخدام التطبيق، وسجلات الأخطاء التقنية التي تصلنا عبر Sentry لإصلاح المشكلات",
          "الكاميرا والميكروفون: يستخدم التطبيق الكاميرا لتصوير المستندات عند طلبك ذلك فقط. وفي الدروس المباشرة أونلاين يستخدم الكاميرا والميكروفون لنقل الصوت والصورة إلى الطرف الآخر أثناء الحصة. يمر الصوت والصورة عبر LiveKit ولا تسجلهما فامي ولا تحفظهما",
          "ملف تعريف الارتباط: نحفظ لغة العرض التي تختارها",
        ],
      },
      {
        heading: "3. بيانات الأطفال والبيانات الحساسة",
        paragraphs: [
          "الحساب لمن عمره 18 سنة أو أكثر، على الموقع وفي التطبيق. يحجز الآباء والأمهات من حساباتهم لأطفالهم. نستخدم بيانات الطفل، ومنها الحساسية والملاحظات الطبية، لتنفيذ الحجز فقط، ولا يطلع عليها إلا العميل صاحب الحجز، ومقدم الخدمة المعين للحجز، وفريق فامي المصرح له",
          "تقارير الحصص (مثل ما حفظه الطالب أو مستواه في الآلة) تعامل كبيانات أطفال، ولا يطلع عليها إلا صاحب الحجز والمدرس وفريق فامي المصرح له",
          "المعلومات الصحية لكبير السن (مثل الأمراض المزمنة والأدوية والحركة) بيانات حساسة. لا نجمعها إلا بموافقة كبير السن أو وليه، وفي حدود ما يلزم للحجز. ولا يطلع عليها إلا مقدم الخدمة المعين بعد قبوله للحجز، وعدد محدود من فريق فامي. ويطلع صاحب الحجز أيضا على ما يسجله مقدم الرعاية في الزيارة",
          "لا نبيع بيانات أحد، ولا نستخدمها للإعلانات",
        ],
      },
      {
        heading: "4. لماذا نستخدم بياناتك",
        items: [
          "إنشاء حسابك والتحقق منه، وتسجيل دخولك",
          "تنفيذ الحجوزات، وربطك بمقدم الخدمة المناسب، وإتمام الدفع والاسترداد",
          "مراجعة مقدمي الخدمة قبل قبولهم، وحماية الأطفال وكبار السن والمستخدمين",
          "إرسال إشعارات ورسائل بريد عن حجوزاتك ومدفوعاتك. يمكنك التحكم فيها حسب النوع من إعدادات الإشعارات",
          "إصلاح الأخطاء وتحسين الخدمة",
          "الالتزام بالقوانين والمتطلبات المحاسبية والضريبية",
        ],
      },
      {
        heading: "5. من يعالج بياناتك",
        paragraphs: [
          "نستعين بمزودي خدمات لتشغيل فامي. يعالج كل منهم البيانات اللازمة لوظيفته فقط:",
        ],
        items: [
          "Supabase: قاعدة البيانات وتخزين الملفات",
          "Vercel: استضافة الموقع والخوادم",
          "Firebase من جوجل: إرسال رمز التحقق برسالة نصية إلى هاتفك، وإحصاءات استخدام التطبيق مثل فتحه وبدء الحجز وإتمام الدفع. ولا نستخدمها للإعلانات",
          "Resend: إرسال رسائل البريد الإلكتروني",
          "باي موب (Paymob): معالجة مدفوعات البطاقات",
          "LiveKit: تشغيل الدروس المباشرة أونلاين",
          "Expo: توصيل إشعارات التطبيق إلى جهازك",
          "Sentry: معالجة تقارير الأخطاء والأعطال وقياسات سرعة التطبيق والموقع. يضم التقرير وصف الخطأ وآخر الخطوات قبله ونوع الجهاز أو المتصفح وإصدار النظام والتطبيق، ومعرفا عشوائيا لنسخة التطبيق على جهازك. ولا نرفق به اسمك ولا رقم هاتفك",
          "Vercel AI Gateway وAnthropic: الترجمة الآلية بين العربية والإنجليزية بنموذج Claude. نرسل ما يكتبه مقدم الخدمة عن نفسه وخدماته وخبراته وشهاداته، والتقييمات والردود عليها، وتقارير الحصص وقد تخص طفلا. وقد تشغل Vercel النموذج لدى مزود سحابي آخر. ولا نرسل المحادثات ولا ملاحظات الحجز ولا البيانات الصحية",
          "Google Maps: عرض الخرائط واختيار العنوان",
          "جوجل وأبل وفيسبوك: عند اختيارك الدخول بحساب أي منها",
        ],
      },
      {
        heading: "6. مشاركة البيانات",
        paragraphs: [
          "نشارك مع مقدم الخدمة ما يلزم لتنفيذ حجزك فقط، مثل اسمك وعنوان الزيارة وملاحظات الحجز. لا يطلع على بطاقات الهوية والمستندات الخاصة بمقدمي الخدمة غير فريق فامي",
          "قد تعالج بعض الجهات المذكورة أعلاه البيانات في دول خارج مصر",
        ],
      },
      {
        heading: "7. الاحتفاظ بالبيانات وحذف الحساب",
        paragraphs: [
          "تبقى بياناتك ما دام حسابك قائما. يمكنك حذف حسابك في أي وقت من التطبيق (الملف الشخصي ثم «حذف حسابي») أو من الصفحة famyeg.com/account/delete",
          "عند حذف الحساب تتحول بياناتك الشخصية إلى بيانات مجهولة الهوية: نحذف الاسم ورقم الهاتف والبريد الإلكتروني والصورة، والعناوين المحفوظة، وأفراد الأسرة، ورموز الإشعارات وتفضيلاتها، ومستندات مقدم الخدمة. ونمسح من الحجوزات السابقة تفاصيل العنوان وبيانات أفراد الأسرة",
          "نحتفظ بسجلات الحجوزات والمدفوعات والمحفظة والتقييمات والرسائل وسجل العمليات دون ربطها بهويتك، ويظهر اسمك فيها «مستخدم محذوف». ونفعل ذلك لأن القانون يلزمنا بحفظ السجلات المالية والمحاسبية، ولحماية الطرف الآخر في الحجز",
          "لا يمكن حذف الحساب إذا كان لديك حجوزات قادمة أو مبالغ مستحقة لفامي أو طلب قيد المراجعة. وإذا كان في محفظتك رصيد فيضيع بعد الحذف، ونطلب منك تأكيد ذلك قبل الحذف",
          "للتفاصيل الكاملة وخطوات الحذف راجع صفحة حذف البيانات: famyeg.com/data-deletion",
        ],
      },
      {
        heading: "8. حقوقك",
        items: [
          "الاطلاع على بياناتك وتصحيحها من صفحة الملف الشخصي",
          "حذف حسابك وبياناتك الشخصية كما هو موضح في البند 7",
          "طلب حذف المعلومات الصحية في أي وقت من صفحة المساعدة",
          "إيقاف الإشعارات ورسائل البريد حسب نوعها",
          `لأي طلب آخر يخص بياناتك تواصل معنا: ${LEGAL_EMAIL_AR}`,
        ],
      },
      {
        heading: "9. أمن البيانات",
        paragraphs: [
          "نحمي البيانات بضوابط وصول تحدد من يرى ماذا، وبتشفير الاتصال بين التطبيق والخوادم. لا يوجد نظام آمن بالكامل، ونعمل على تحسين الحماية باستمرار",
        ],
      },
      {
        heading: "10. تحديث هذه السياسة",
        paragraphs: ["قد نحدث هذه السياسة، وسنغير تاريخ «آخر تحديث» أعلى الصفحة عند كل تحديث"],
      },
    ],
  },
  en: {
    title: "Privacy Policy",
    lead: "This page explains what data Famy collects, why, who processes it, and how you control it.",
    updatedLabel: "Last updated",
    updated: PRIVACY_UPDATED_EN,
    sections: [
      {
        heading: "1. Who we are",
        paragraphs: [
          "Famy is a platform that connects families with independent service providers: babysitters, Quran teachers, language, music and school tutors, and companions for older adults, at home or online. This policy covers the website famyeg.com and the Famy app.",
          operatorEn,
          `Privacy contact: ${LEGAL_EMAIL_EN}`,
        ],
      },
      {
        heading: "2. Data we collect",
        items: [
          "Account: name, phone number (verified by SMS), email, birth date, gender and profile photo. If you sign in with Google, Apple or Facebook we receive your name and email as that service allows.",
          "Addresses: the addresses you save, access details, and the map location when you pick one.",
          "Family: details of the children and family members you book for, such as name, birth date, gender and school level. You can add the name and phone number of an emergency contact.",
          "Health: allergies and medical notes for a child or any family member, if you add them. For an older adult, also chronic conditions, medication, mobility, and the doctor's name and phone number. During an elder care visit the caregiver records the person's general condition, the medication taken, and readings such as blood pressure, blood sugar, temperature and pulse. This is sensitive data (section 3).",
          "Providers: national ID card, certificates and other documents required to register, their bio and experience, the name, phone number and relationship of people we can ask about their work, and the account that receives their earnings: a bank account, phone wallet or InstaPay.",
          "Bookings: service, time, address and notes, messages between customer and provider, ratings, and lesson reports.",
          "Payments: payment, wallet, refund and fee records. Cards are processed by Paymob, and Famy does not store card numbers.",
          "Device: your device push token, a random ID for the app installation, app usage statistics, and technical error logs sent to us through Sentry to fix problems.",
          "Camera and microphone: the app uses the camera to photograph documents only when you ask it to. In live online lessons it uses the camera and microphone to send your audio and video to the other participant during the lesson. Audio and video pass through LiveKit, and Famy does not record or store them.",
          "Cookie: we store the display language you choose.",
        ],
      },
      {
        heading: "3. Children and sensitive data",
        paragraphs: [
          "An account is for people aged 18 and over, on the website and in the app. Parents book for their children from their own accounts. We use a child's data, including allergies and medical notes, only to carry out the booking. It is visible only to the customer who made the booking, the provider assigned to the booking, and authorised Famy staff.",
          "Lesson reports (such as what a student has memorised or their level on an instrument) are treated as children's data. Only the customer who made the booking, the teacher and authorised Famy staff can see them.",
          "An older adult's health information (such as chronic conditions, medication and mobility) is sensitive data. We collect it only with the consent of the older adult or their guardian, and only as far as needed for the booking. It is visible only to the provider assigned once they accept the booking, and a limited number of Famy staff. The customer who made the booking can also see what the caregiver records during the visit.",
          "We do not sell anyone's data and we do not use it for advertising.",
        ],
      },
      {
        heading: "4. Why we use your data",
        items: [
          "To create and verify your account and sign you in.",
          "To carry out bookings, match you with the right provider, and complete payments and refunds.",
          "To review providers before approving them, and to protect children, older adults and users.",
          "To send notifications and emails about your bookings and payments. You can control them by type in notification settings.",
          "To fix errors and improve the service.",
          "To meet legal, accounting and tax requirements.",
        ],
      },
      {
        heading: "5. Who processes your data",
        paragraphs: [
          "We use service providers to run Famy. Each processes only the data needed for its role:",
        ],
        items: [
          "Supabase: database and file storage.",
          "Vercel: hosting for the website and servers.",
          "Firebase by Google: sending the verification code by SMS to your phone, and app usage statistics such as opening the app, starting a booking and completing a payment. We do not use them for advertising.",
          "Resend: sending emails.",
          "Paymob: processing card payments.",
          "LiveKit: running live online lessons.",
          "Expo: delivering app notifications to your device.",
          "Sentry: processing error and crash reports and speed measurements for the app and the website. A report includes the error, the last steps before it, the device or browser type, the system and app versions, and a random ID for the app installation. We do not attach your name or phone number to it.",
          "Vercel AI Gateway and Anthropic: automatic translation between Arabic and English with the Claude model. We send what providers write about themselves, their services, experience and certificates, reviews and replies to them, and lesson reports, which can be about a child. Vercel may run the model at another cloud provider. We do not send chats, booking notes or health data.",
          "Google Maps: showing maps and choosing an address.",
          "Google, Apple and Facebook: when you choose to sign in with one of them.",
        ],
      },
      {
        heading: "6. Sharing data",
        paragraphs: [
          "We share with a provider only what is needed to carry out your booking, such as your name, the visit address and booking notes. Only Famy staff can see providers' ID cards and documents.",
          "Some of the companies listed above may process data in countries outside Egypt.",
        ],
      },
      {
        heading: "7. Retention and account deletion",
        paragraphs: [
          'We keep your data while your account exists. You can delete your account at any time in the app (Profile, then "Delete my account") or at famyeg.com/account/delete.',
          "When you delete your account your personal data is anonymised: we remove your name, phone number, email and photo, your saved addresses, your family members, your push tokens and notification preferences, and a provider's documents. We also clear address details and family member details from past bookings.",
          'We keep booking, payment, wallet, rating and message records and the activity log without linking them to your identity. Your name appears in them as "Deleted user". We do this because the law requires us to keep financial and accounting records, and to protect the other party to a booking.',
          "An account cannot be deleted while you have upcoming bookings, amounts owed to Famy or a request under review. Any wallet balance is lost after deletion, and we ask you to confirm this first.",
          "For the full details and steps, see the data deletion page: famyeg.com/data-deletion",
        ],
      },
      {
        heading: "8. Your rights",
        items: [
          "See and correct your data from the profile page.",
          "Delete your account and personal data as described in section 7.",
          "Ask us to delete health information at any time through the Help page.",
          "Turn off notifications and emails by type.",
          `For any other request about your data, contact us: ${LEGAL_EMAIL_EN}`,
        ],
      },
      {
        heading: "9. Data security",
        paragraphs: [
          "We protect data with access controls that decide who can see what, and with encrypted connections between the app and our servers. No system is fully secure, and we keep improving our protections.",
        ],
      },
      {
        heading: "10. Changes to this policy",
        paragraphs: [
          'We may update this policy, and we will change the "Last updated" date at the top of the page each time.',
        ],
      },
    ],
  },
};

export const TERMS_DOC: LegalDoc = {
  ar: {
    title: "الشروط والأحكام",
    lead: "باستخدامك فامي فإنك توافق على هذه الشروط، فاقرأها بعناية",
    updatedLabel: "آخر تحديث",
    updated: TERMS_UPDATED_AR,
    sections: [
      {
        heading: "1. عن الخدمة",
        paragraphs: [
          "فامي منصة وسيطة تربط العملاء بمقدمي خدمات مستقلين: جليسات أطفال، ومحفظي قرآن، ومدرسي لغات وموسيقى ومواد دراسية، ومرافقين لكبار السن، في المنزل أو أونلاين. مقدمو الخدمة ليسوا موظفين لدى فامي",
          "فامي ليست جهة طبية ولا تقدم خدمات طوارئ. في الحالات الطارئة اتصل بالإسعاف على الرقم 123",
          operatorAr,
          `للتواصل: ${LEGAL_EMAIL_AR}`,
        ],
      },
      {
        heading: "2. الحساب",
        items: [
          "الحساب لمن عمره 18 سنة أو أكثر، على الموقع وفي التطبيق، للعملاء ومقدمي الخدمة",
          "يجب أن تقدم بيانات صحيحة، وأن تحافظ على سرية حسابك",
          "يتحقق التطبيق من رقم هاتفك برسالة نصية",
          "يحجز الآباء والأمهات من حساباتهم لأطفالهم، ويكونون مسؤولين عن صحة بيانات الطفل",
          "يمكنك حذف حسابك في أي وقت كما هو موضح في صفحة حذف البيانات",
        ],
      },
      {
        heading: "3. الحجز",
        items: [
          "يظهر لك سعر الخدمة والموعد قبل تأكيد كل حجز",
          "يصبح الحجز مؤكدا عندما يقبله مقدم الخدمة، وفي بعض الخدمات يطلب الدفع بعد قبوله",
          "يلتزم العميل بالحضور في الموعد وبتوفير بيانات وعنوان صحيحين",
          "يمكن الدفع بالبطاقة أو من محفظة فامي أو بطرق أخرى تظهر لك عند الحجز، حسب المتاح",
        ],
      },
      {
        heading: "4. الإلغاء والاسترداد",
        items: [
          "لكل خدمة شروط إلغاء خاصة بها حسب نوعها ونمطها (أونلاين أو في المنزل). تظهر لك مدة الإلغاء المجاني ومقدار الرسوم قبل تأكيد الحجز",
          "الإلغاء مجاني حتى وقت محدد قبل بداية الحجز. بعد ذلك تطبق رسوم إلغاء تحددها فامي، وقد تكون مبلغا ثابتا أو نسبة من قيمة الحجز، ولا تزيد أبدا عن قيمة الحجز",
          "تطبق الرسوم أيضا إذا ألغى العميل بعد أن تحرك مقدم الخدمة إليه، أو إذا لم يحضر العميل. تذهب الرسوم كاملة إلى مقدم الخدمة",
          "إذا ألغى العميل حجزا مدفوعا مسبقا قبل بدايته، يعود المبلغ إلى محفظة فامي تلقائيا بعد خصم رسوم الإلغاء إن وجدت، مهما كانت طريقة الدفع. وإذا كان الدفع لم يتم بعد، يعاد إلى المحفظة ما حجز منها لهذا الحجز",
          "إذا ألغى مقدم الخدمة حجزا مدفوعا مسبقا قبل بدايته، يعاد المبلغ كاملا إلى محفظة فامي، ولا تطبق على العميل أي رسوم",
          "إذا توقفت الخدمة بعد بدايتها، تحتفظ فامي بالمبلغ حتى تراجع ما حدث، ثم تقرر رده للعميل أو دفعه لمقدم الخدمة أو تقسيمه بينهما، وتبلغ الطرفين بالقرار",
          "تعتبر الخدمة قد بدأت عند موعد الحجز، أو عند دخول الطرفين إلى الحصة الأونلاين إذا دخلا قبل الموعد",
          "إذا لم يحضر مقدم الخدمة، لا تطبق على العميل أي رسوم، ويعاد له المبلغ المدفوع. في الحجوزات في المنزل يبلغ العميل عن ذلك من التطبيق ويراجع فريق فامي البلاغ",
          "رصيد المحفظة يمكن استخدامه في أي حجز قادم على فامي",
          "إذا لم تتوفر بيانات حضور واضحة، يراجع فريق فامي الحجز ويقرر التسوية المناسبة",
          "قد يؤدي تكرار الإلغاء أو عدم الحضور إلى إيقاف الحساب",
        ],
      },
      {
        heading: "5. الأسعار والعمولة",
        paragraphs: [
          "يحدد مقدم الخدمة سعره، ويظهر لك السعر قبل الحجز. تأخذ فامي عمولة من أرباح مقدم الخدمة مقابل استخدام المنصة، وتحددها فامي وقد تتغير، ولا تضاف إلى السعر الذي تدفعه كعميل بعد تأكيد الحجز",
        ],
      },
      {
        heading: "6. مسؤوليات مقدم الخدمة",
        items: [
          "تقديم بيانات ومستندات صحيحة، وقبول مراجعتها من فريق فامي قبل الموافقة عليه",
          "الحضور في الموعد وتقديم الخدمة بجودة وأمانة، والتعامل باحترام مع العملاء وأطفالهم",
          "الالتزام بقواعد السلامة في البند 7، وبسياسة الخصوصية في الحفاظ على بيانات العملاء والأطفال",
          "كل مقدم خدمة مسؤول عن خدمته، وتتدخل فامي لمراجعة البلاغات والنزاعات",
        ],
      },
      {
        heading: "7. قاعدة السلامة",
        paragraphs: [
          "في خدمات رعاية الأطفال والدروس في المنزل، يجب أن توجد كاميرا تعمل أو شخص بالغ مسؤول طوال الزيارة. وقد تكون في منزل العميل كاميرات مراقبة أثناء الخدمة",
        ],
      },
      {
        heading: "8. الاستخدام المقبول",
        items: [
          "لا تستخدم فامي لأي غرض مخالف للقانون أو الآداب، ولا تنشر محتوى مسيئا",
          "يمكنك الإبلاغ عن أي مستخدم أو محتوى من التطبيق، وتراجع فريق فامي البلاغات",
          "يحق لفامي إخفاء أو حذف المحتوى المخالف، وإيقاف الحسابات المخالفة",
        ],
      },
      {
        heading: "9. حدود المسؤولية",
        paragraphs: [
          "فامي وسيط، ولا تتحمل المسؤولية عن جودة الخدمة التي يقدمها مقدم الخدمة المستقل إلا بالقدر الذي يقرره القانون. نعمل على مراجعة مقدمي الخدمة ومعالجة الشكاوى، لكننا لا نضمن نتيجة أي خدمة",
        ],
      },
      {
        heading: "10. الخصوصية",
        paragraphs: ["تسري سياسة الخصوصية المنشورة على famyeg.com/privacy على استخدامك فامي"],
      },
      {
        heading: "11. تعديل الشروط والقانون المطبق",
        paragraphs: [
          "قد نحدث هذه الشروط، وسنغير تاريخ «آخر تحديث» عند كل تحديث. استمرارك في استخدام فامي بعد التحديث يعني موافقتك عليه",
          "تخضع هذه الشروط لقوانين جمهورية مصر العربية",
        ],
      },
    ],
  },
  en: {
    title: "Terms and Conditions",
    lead: "By using Famy you agree to these terms, so please read them carefully.",
    updatedLabel: "Last updated",
    updated: TERMS_UPDATED_EN,
    sections: [
      {
        heading: "1. About the service",
        paragraphs: [
          "Famy is a marketplace that connects customers with independent service providers: babysitters, Quran teachers, language, music and school tutors, and companions for older adults, at home or online. Providers are not Famy employees.",
          "Famy is not a medical provider and does not offer emergency services. In an emergency call the ambulance on 123.",
          operatorEn,
          `Contact: ${LEGAL_EMAIL_EN}`,
        ],
      },
      {
        heading: "2. Your account",
        items: [
          "An account is for people aged 18 and over, on the website and in the app, for customers and providers.",
          "You must give accurate details and keep your account secure.",
          "The app verifies your phone number by SMS.",
          "Parents book for their children from their own accounts and are responsible for the accuracy of the child's details.",
          "You can delete your account at any time as described on the data deletion page.",
        ],
      },
      {
        heading: "3. Bookings",
        items: [
          "You see the service price and time before you confirm each booking.",
          "A booking is confirmed when the provider accepts it, and for some services payment is requested after acceptance.",
          "The customer must be available at the booked time and provide an accurate address and details.",
          "You can pay by card, from your Famy wallet, or by other methods shown when you book, where available.",
        ],
      },
      {
        heading: "4. Cancellation and refunds",
        items: [
          "Each service has its own cancellation terms, depending on its type and mode (online or at home). You see the free-cancellation period and the fee before you confirm a booking.",
          "Cancellation is free up to a set time before the booking starts. After that a cancellation fee set by Famy applies. It may be a fixed amount or a percentage of the booking, and is never more than the booking amount.",
          "The fee also applies if the customer cancels after the provider has set off, or if the customer does not show up. The whole fee goes to the provider.",
          "If a customer cancels a paid booking before it starts, the amount returns to the Famy wallet automatically after any cancellation fee is deducted, whichever payment method was used. If payment has not been made yet, the wallet amount reserved for the booking is returned to the wallet.",
          "If a provider cancels a paid booking before it starts, the full amount is returned to the Famy wallet, and no fee applies to the customer.",
          "If the service stops after it has started, Famy keeps the amount until we review what happened, then decides whether to return it to the customer, pay the provider, or split it between them, and both parties are notified of the decision.",
          "The service is considered to have started at the booked time, or when both parties join the online lesson if they joined before that time.",
          "If the provider does not show up, no fee applies to the customer and the amount paid is refunded. For at-home bookings the customer reports it in the app and the Famy team reviews the report.",
          "Wallet balance can be used for any future booking on Famy.",
          "If there is no clear attendance data, the Famy team reviews the booking and decides a fair settlement.",
          "Repeated cancellations or no-shows may lead to account suspension.",
        ],
      },
      {
        heading: "5. Prices and commission",
        paragraphs: [
          "The provider sets their own price, and you see it before you book. Famy takes a commission from the provider's earnings for using the platform. Famy sets the commission and it may change. It is not added to the price you pay as a customer after you confirm a booking.",
        ],
      },
      {
        heading: "6. Provider responsibilities",
        items: [
          "Give accurate details and documents, and accept that the Famy team reviews them before approval.",
          "Arrive on time, deliver the service with quality and honesty, and treat customers and their children with respect.",
          "Follow the safety rule in section 7 and the Privacy Policy when handling customers' and children's data.",
          "Each provider is responsible for their own service, and Famy steps in to review reports and disputes.",
        ],
      },
      {
        heading: "7. Safety rule",
        paragraphs: [
          "For childcare and in-home lessons, a working camera or a responsible adult must be present for the whole visit. The customer's home may have security cameras during the service.",
        ],
      },
      {
        heading: "8. Acceptable use",
        items: [
          "Do not use Famy for anything unlawful or improper, and do not post abusive content.",
          "You can report any user or content from the app, and the Famy team reviews reports.",
          "Famy may hide or remove content that breaks these terms and suspend accounts that do.",
        ],
      },
      {
        heading: "9. Limits of liability",
        paragraphs: [
          "Famy is an intermediary and is not responsible for the quality of the service an independent provider delivers, except as the law requires. We review providers and handle complaints, but we do not guarantee the result of any service.",
        ],
      },
      {
        heading: "10. Privacy",
        paragraphs: [
          "The Privacy Policy published at famyeg.com/privacy applies to your use of Famy.",
        ],
      },
      {
        heading: "11. Changes and governing law",
        paragraphs: [
          'We may update these terms and will change the "Last updated" date each time. If you keep using Famy after an update, you accept it.',
          "These terms are governed by the laws of the Arab Republic of Egypt.",
        ],
      },
    ],
  },
};

export const DATA_DELETION_DOC: LegalDoc = {
  ar: {
    title: "حذف البيانات",
    lead: "يمكنك حذف حسابك وبياناتك الشخصية من فامي في أي وقت. هذه الصفحة تشرح الخطوات وما الذي يحذف وما الذي يبقى",
    updatedLabel: "آخر تحديث",
    updated: LEGAL_UPDATED_AR,
    sections: [
      {
        heading: "كيف تحذف حسابك من التطبيق",
        items: [
          "افتح تطبيق فامي وسجل الدخول",
          "اذهب إلى الملف الشخصي واختر «حذف حسابي»",
          "اقرأ ما سيحذف وما سيبقى، واكتب كلمة التأكيد، ثم اضغط «حذف حسابي نهائيا»",
        ],
      },
      {
        heading: "كيف تحذف حسابك من الموقع",
        items: [
          "افتح famyeg.com/account/delete",
          "سجل الدخول بالطريقة نفسها التي أنشأت بها حسابك: الهاتف أو البريد الإلكتروني أو جوجل",
          "أكد الحذف من الصفحة",
        ],
      },
      {
        heading: "حساب أنشأته بفيسبوك أو أبل أو جوجل",
        paragraphs: [
          "إزالة تطبيق فامي من إعدادات فيسبوك أو أبل أو جوجل توقف الدخول بالحساب، لكنها لا تحذف بياناتك من فامي. لحذف بياناتك من فامي اتبع إحدى الطريقتين السابقتين",
        ],
      },
      {
        heading: "إذا لم تتمكن من الدخول",
        paragraphs: [
          `أرسل طلب الحذف إلى ${LEGAL_EMAIL_AR} من البريد الذي سجلت به أو اذكر رقم هاتفك المسجل، وسنتحقق من هويتك قبل الحذف`,
        ],
      },
      {
        heading: "ما الذي يحذف",
        items: [
          "اسمك ورقم هاتفك وبريدك الإلكتروني وصورة الملف الشخصي",
          "العناوين المحفوظة وأفراد الأسرة والأطفال المسجلون",
          "رموز الإشعارات على أجهزتك وتفضيلات الإشعارات",
          "مستندات وصور مقدم الخدمة ونبذته",
          "تفاصيل العنوان وبيانات أفراد الأسرة داخل حجوزاتك السابقة",
          "ارتباط رقم هاتفك بحسابك، فيمكنك استخدامه في إنشاء حساب جديد",
        ],
      },
      {
        heading: "ما الذي يبقى",
        paragraphs: [
          "نحتفظ بسجلات الحجوزات والمدفوعات والمحفظة والتقييمات والرسائل وسجل العمليات، دون ربطها بهويتك، ويظهر اسمك فيها «مستخدم محذوف». نحتفظ بها لأن القانون يلزمنا بحفظ السجلات المالية والمحاسبية، ولحماية الطرف الآخر في الحجز",
        ],
      },
      {
        heading: "ما يجب أن تعرفه قبل الحذف",
        items: [
          "لا يمكن حذف الحساب إذا كان لديك حجوزات قادمة. أنه الحجوزات أو ألغها أولا",
          "لا يمكن حذف الحساب إذا كانت عليك مبالغ مستحقة لفامي، مثل رسوم إلغاء. سددها أولا",
          "إذا كانت لك مستحقات لدى فامي بصفتك مقدم خدمة، تواصل مع الدعم قبل الحذف",
          "إذا كان هناك طلب قيد المراجعة، تواصل مع الدعم. يمكنك حذف الحساب بعد انتهاء المراجعة",
          "إذا كان في محفظتك رصيد فسيضيع بعد الحذف ولن يسترد، ونطلب تأكيدك على ذلك",
          "الحذف نهائي ولا يمكن التراجع عنه",
        ],
      },
      {
        heading: "التواصل",
        paragraphs: [`لأي سؤال عن بياناتك: ${LEGAL_EMAIL_AR}`],
      },
    ],
  },
  en: {
    title: "Data Deletion",
    lead: "You can delete your account and personal data from Famy at any time. This page explains the steps, what is deleted and what is kept.",
    updatedLabel: "Last updated",
    updated: LEGAL_UPDATED_EN,
    sections: [
      {
        heading: "How to delete your account in the app",
        items: [
          "Open the Famy app and sign in.",
          'Go to Profile and choose "Delete my account".',
          'Read what will be deleted and what will be kept, type the confirmation word, then tap "Delete my account permanently".',
        ],
      },
      {
        heading: "How to delete your account on the website",
        items: [
          "Open famyeg.com/account/delete.",
          "Sign in the same way you created your account: phone, email or Google.",
          "Confirm the deletion on the page.",
        ],
      },
      {
        heading: "If you signed up with Facebook, Apple or Google",
        paragraphs: [
          "Removing the Famy app from your Facebook, Apple or Google settings stops sign-in with that account, but it does not delete your data from Famy. To delete your data from Famy, use one of the two methods above.",
        ],
      },
      {
        heading: "If you cannot sign in",
        paragraphs: [
          `Send your deletion request to ${LEGAL_EMAIL_EN} from the email you registered with, or include your registered phone number. We will verify your identity before deleting.`,
        ],
      },
      {
        heading: "What is deleted",
        items: [
          "Your name, phone number, email and profile photo.",
          "Saved addresses, family members and children you registered.",
          "Push tokens on your devices and notification preferences.",
          "A provider's documents, photos and bio.",
          "Address details and family member details inside your past bookings.",
          "The link between your phone number and your account, so you can use it to create a new account.",
        ],
      },
      {
        heading: "What is kept",
        paragraphs: [
          'We keep booking, payment, wallet, rating and message records and the activity log without linking them to your identity. Your name appears in them as "Deleted user". We keep them because the law requires us to keep financial and accounting records, and to protect the other party to a booking.',
        ],
      },
      {
        heading: "What to know before deleting",
        items: [
          "An account cannot be deleted while you have upcoming bookings. Finish or cancel them first.",
          "An account cannot be deleted while you owe Famy money, such as a cancellation fee. Pay it first.",
          "If Famy owes you money as a provider, contact support before deleting.",
          "If a request is under review, contact support. You can delete the account once the review ends.",
          "Any balance in your wallet is lost after deletion and cannot be recovered, and we ask you to confirm this.",
          "Deletion is permanent and cannot be undone.",
        ],
      },
      {
        heading: "Contact",
        paragraphs: [`For any question about your data: ${LEGAL_EMAIL_EN}`],
      },
    ],
  },
};

export const LEGAL_DOCS: Record<LegalPageKey, LegalDoc> = {
  privacy: PRIVACY_DOC,
  terms: TERMS_DOC,
  "data-deletion": DATA_DELETION_DOC,
};

export { LEGAL_HEAD } from "./legalHead";
