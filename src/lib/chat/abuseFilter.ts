/**
 * Abusive-word filter for booking chat messages and public reviews, shared by
 * the web app and the mobile app (mobile imports it through the `@shared/*`
 * alias). Pure, framework-free.
 *
 * Client mirror of public.contains_abusive_language()
 * (supabase/migrations/20261226110000_abusive_language_filter.sql). The
 * triggers that call it are authoritative; this only lets the UI answer before
 * sending. Both must give the same answer: the word lists are compared in
 * __tests__ and the shared cases in abuseFilterCases.ts run against both.
 *
 * A miss is better than a false alarm: a missed insult can still be reported
 * and the sender blocked, but a refused normal sentence cannot be sent. So:
 *   - whole words only, and a word with a normal meaning is left out («ابن الحرام»
 *     in fiqh, «شراميط» as rags, «ولاد الكلب» as puppies);
 *   - words with a normal meaning too («كلب», «واطي») count only after «يا»;
 *   - «يا X يا Y» and «يا X أو / ولا Y» mean «either X or Y», not an insult;
 *   - an insult after a word such as «قال» is a report («ابنك قال لي يا كلب»)
 *     and passes, except after «بتقول إيه»; so does talk about a «كلمة»;
 *   - an animal counts only when it ends the sentence («يا حمار», not «يا حمار
 *     الوحش») and the text is not a story, a song, a game or a lesson.
 * Deliberate exception: «كسمك» stays although it can mean «like a fish»; it is
 * the most common insult in Egypt and that reading is very rare in a chat.
 * Deliberate misses: mild words («يا زفت») and letters with spaces between them.
 *
 * Steps (identical in SQL):
 *   1. Lower-case A-Z; remove diacritics, tatweel and invisible characters.
 *   2. One form per letter: أإآٱ -> ا, ة -> ه, ى ئ ی -> ي, ؤ -> و, ک -> ك.
 *   3. Punctuation, symbols and new lines become « | »: words of two sentences
 *      never join. Spaces become one space.
 *   4. Match the lists between spaces. Each letter may be repeated («كلللب»); a
 *      letter written twice in the list needs two or more, so «Niger» passes.
 */

/** Always abusive. May follow «و ف» and «ال بال لل ل ب». */
export const ABUSE_ALWAYS =
  "شرموط|شرموطه|شرموطين|قحبه|قحاب|متناك|متناكه|متناكين|منيوك|منيوكه|منيوكين|نياكه|" +
  "خولات|عاهره|عاهرات|كسمك|كسمكم|كسامك|كسختك|مص زبي|مصي زبي|" +
  "كس ام|كس امك|كس امكم|كس امه|كس امها|كس اخت|كس اختك|كس اختكم|كسم امك|" +
  "fuck|fucks|fucked|fucker|fuckers|fucking|fuckin|fuking|motherfucker|motherfuckers|motherfucking|" +
  "bitch|bitches|asshole|assholes|cunt|cunts|whore|whores|slut|sluts|bastard|bastards|" +
  "dickhead|dickheads|shit|bullshit|shithead|wanker|wankers|nigger|niggers|nigga|niggas|faggot|faggots|" +
  "sharmota|sharmoota|sharmouta|sharmuta|metnak|metnaka|kosomak|kosomk|kos omak|5awal|ya khawal|ya kalb";

/** Abusive when said to someone. */
export const ABUSE_PHRASES =
  "يا ابن الكلب|يا بن الكلب|يابن الكلب|يا ابن اللبوه|يابن اللبوه|ابن الوسخه|بنت الوسخه|ولاد الوسخه|" +
  "ابن العرص|ابن الجزمه|يا ابن الحرام|يلعن دين امك|ملعون ابوك|يلعن ابوك|يلعن امك|يلعن اهلك|يلعن دينك|" +
  "ينعل ابوك|ينعل امك|ينعل اهلك|ينعل دينك";

/** No normal meaning when said to a person: after «أنت», «أنتي» or «يا». */
export const ABUSE_INSULTS = "غبي|غبيه|حقير|حقيره|سافل|سافله|لوطي|ديوث";

/** Only after «يا» («هل أنت متخلف عن الحصة؟»). */
export const ABUSE_CALLED = "متخلف|متخلفه";

/** Normal words too: only after a «يا» that is the only one in the text. */
export const ABUSE_CALLED_ALONE = "وسخ|وسخه|قذر|قذره|زباله|جزمه|معفن|معفنه|واطي|واطيه|خول|عرص|معرص";

/**
 * Animals: also only at the end of a sentence, outside stories and lessons
 * («يا ولاد الكلب» is an insult, «يا ولاد الكلب بيعض» warns the children).
 */
export const ABUSE_ANIMALS =
  "كلب|كلبه|كلاب|حمار|حماره|حيوان|حيوانه|خنزير|خنزيره|لبوه|ولاد الكلب|بنت الكلب";

/** What follows, up to the end, is what someone said. Not with «إيه» after it. */
export const ABUSE_SPEECH =
  "قال|قالت|قالوا|قالي|قالتلي|قالها|قاله|قالتله|يقول|يقولي|يقوله|تقول|تقولي|تقوله|تقولها|نقول|" +
  "بيقول|بيقولي|بيقوله|بيقولوا|بتقول|بتقولي|بتقوله|تقل|تقولوا|متقولش|ماتقولش|متقوليش|ماتقوليش|" +
  "قولي|قولوا|شتم|شتمه|شتمها|شتمني|شتمته|بيشتم|شتمت|" +
  "ينادي|بينادي|بتنادي|نادت|يناديه|بيناديه|اتقاله|يقولها|وصفه|كتبت|سمع|سمعت|بيكررها";

/** The text talks about the words themselves. */
export const ABUSE_WORDING = "كلمه|بكلمه|كلمات|معني";

/** A story, a song, a game or a lesson. */
export const ABUSE_STORY =
  "قصه|القصه|حكايه|الحكايه|اغنيه|الاغنيه|غني|نغني|نشيد|النشيد|مسرحيه|المسرحيه|تمثيل|دور|دورك|دوري|" +
  "لعبه|اللعبه|نلعب|وانا|واحنا|جحا|الاسد|الارنب|الثعلب|القطه|الفيل|القرد|الذيب|النمر|الحصان|الفلاح|" +
  "مزرعه|المزرعه|حيوانات|الحيوانات|صوت|درس|الدرس|جمله|الجمله|ترجم|ترجمه|اعرب|اعراب|نداء|المنادي|سوره|" +
  "اقرا|كرر|حرف|نتعلم|هنتعلم";

/** «كلب» -> «ك+ل+ب+»; a doubled letter «ss» -> «s{2,}». */
const loose = (list: string) =>
  list.replace(/([a-z\u0621-\u064a])\1/g, "$1{2,}").replace(/([a-z\u0621-\u064a])(?!\{)/g, "$1+");

const YA = "و?ي+ا+ ?";
const YOU = "[وف]?ا+ن+ت+[يو]*ا* ";
const OR = "(?:او|ولا) ";
const LONE = loose(ABUSE_CALLED_ALONE);
const ANIMALS = loose(ABUSE_ANIMALS);
const INSULTS = loose(`${ABUSE_INSULTS}|${ABUSE_CALLED}`);

const ALWAYS = new RegExp(` [وف]?(?:ال|بال|لل|ل|ب)?(?:${loose(ABUSE_ALWAYS)}) `);
const SPEECH = new RegExp(` [وف]?(?:${ABUSE_SPEECH}) (?!ايه ).*`);
const WORDING = new RegExp(` (?:${ABUSE_WORDING}) `);
const AIMED = new RegExp(
  ` (?:(?:${loose(ABUSE_PHRASES)})` +
    `|${YOU}(?:${loose(ABUSE_INSULTS)})` +
    `|${YA}(?:${INSULTS})(?! (?:\\| )?(?:و?ي+ا+|${OR}))` +
    // «يا كلب يا زبالة»: two insults in a row are not «either, or».
    `|${YA}(?:${INSULTS}|${LONE}|${ANIMALS}) (?:\\| )?${YA}(?:${INSULTS}|${LONE})` +
    `|${YA}(?:${INSULTS}|${LONE}) (?:\\| )?${YA}(?:${ANIMALS})) `,
);
const TWO_CALLS = / و?ي+ا+ (?:.* )?و?ي+ا+ /;
const CALLED_ALONE = new RegExp(` ${YA}(?:${LONE}) (?!${OR})`);
const STORY = new RegExp(` (?:${ABUSE_STORY}) `);
const ANIMAL = new RegExp(` ${YA}(?:${ANIMALS}) (?:${YOU})?(?:\\||$)`);
// As the whole sentence only: «أنت حمار», not «ارسم أنت حمار». «أنت واطي» is about the sound.
const YOU_ARE = new RegExp(
  `(?:^|\\|) ${YOU}(?!و+ا+ط+ي+)(?:${ANIMALS}|${LONE}|${INSULTS}) (?:\\||$)`,
);

/** Diacritics, tatweel, zero-width and direction marks, soft hyphen. */
const INVISIBLE =
  /[\u00ad\u0610-\u061a\u061c\u0640\u064b-\u065f\u0670\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
/** Anything that is not a Latin or Arabic letter, a digit or a space. */
const BREAK =
  /[^a-z0-9\u00c0-\u024f\u0621-\u064a\u0660-\u0669\u0671-\u06d3\u06f0-\u06f9 \t\u00a0]+/g;

const LETTERS: Record<string, string> = {
  أ: "ا",
  إ: "ا",
  آ: "ا",
  ٱ: "ا",
  ة: "ه",
  ى: "ي",
  ئ: "ي",
  ی: "ي",
  ؤ: "و",
  ک: "ك",
};

/** The reason shown when sending a review fails: its words, or something else. */
export function reviewErrorKey(error: unknown, fallback: string): string {
  return error instanceof Error && error.message === "abusive_language"
    ? "ugc.abusiveText"
    : fallback;
}

/** True when the text has a clearly abusive word or phrase (see above). */
export function containsAbusiveLanguage(text: string): boolean {
  const normalized = text
    .replace(/[A-Z]/g, (c) => c.toLowerCase())
    .replace(INVISIBLE, "")
    .replace(/[أإآٱةىئیؤک]/g, (c) => LETTERS[c])
    .replace(BREAK, " | ");
  const words = ` ${normalized} `.replace(/[ \t\u00a0]+/g, " ");
  if (ALWAYS.test(words)) return true;
  if (WORDING.test(words)) return false;
  const said = words.replace(SPEECH, " ");
  if (AIMED.test(said)) return true;
  const calledOnce = !TWO_CALLS.test(words);
  if (calledOnce && CALLED_ALONE.test(said)) return true;
  if (STORY.test(words)) return false;
  return (calledOnce && ANIMAL.test(said)) || YOU_ARE.test(said);
}
