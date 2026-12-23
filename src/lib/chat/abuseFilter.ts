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
 * Small on purpose: only clearly abusive words, matched as whole words. A word
 * that also has a normal meaning is left out («خول» as «gave the right to»,
 * «عرص» as a typo of «عرض», «كلب», «prick», «retard»), or is only blocked when
 * it is aimed at a person («يا كلب», «أنت حمار»). A missed insult can still be
 * reported and the sender blocked; a blocked normal sentence cannot be sent.
 *
 * Steps (identical in SQL):
 *   1. Lower-case A-Z; remove diacritics, tatweel and invisible characters.
 *   2. One form per letter: أإآٱ -> ا, ة -> ه, ى ئ ی -> ي, ؤ -> و, ک -> ك.
 *   3. Every run of characters that are not letters or digits becomes one space.
 *   4. Match the lists between spaces. Each letter may be repeated («كلللب»); a
 *      letter written twice in the list needs two or more, so «Niger» passes.
 */

/** Always abusive. May follow «و ف» and «ال بال لل ل ب». */
export const ABUSE_WORDS =
  "شرموط شرموطه شرموطين شراميط قحبه قحاب متناك متناكه متناكين منيوك منيوكه منيوكين نياكه " +
  "خولات عاهره عاهرات كسمك كسمكم كسامك كسختك " +
  "fuck fucks fucked fucker fuckers fucking fuckin fuking motherfucker motherfuckers motherfucking " +
  "bitch bitches asshole assholes cunt cunts whore whores slut sluts bastard bastards " +
  "dickhead dickheads shit bullshit shithead wanker wankers nigger niggers nigga niggas faggot faggots " +
  "sharmota sharmoota sharmouta sharmuta metnak metnaka kosomak kosomk 5awal";

/** Abusive as a phrase, separated by «|». */
export const ABUSE_PHRASES =
  "كس ام|كس امك|كس امكم|كس امه|كس امها|كس اخت|كس اختك|كس اختكم|كسم امك|" +
  "يا ابن الكلب|يابن الكلب|ابن كلب|بنت كلب|بنت الكلب|ولاد الكلب|ولاد كلب|" +
  "ابن الوسخه|ابن وسخه|بنت الوسخه|ولاد الوسخه|ابن الحرام|ولاد الحرام|ابن العرص|" +
  "يا ابن اللبوه|يابن اللبوه|ابن لبوه|ابن الجزمه|يا متخلف|يا متخلفه|" +
  "يلعن ابوك|يلعن امك|يلعن اهلك|يلعن دين|يلعن دينك|ينعل ابوك|ينعل امك|ينعل اهلك|ينعل دين|ينعل دينك|" +
  "ملعون ابوك|ميتين امك|ميتين اهلك|مص زبي|مصي زبي|kos omak|ya kalb|ya khawal";

/** Abusive only when aimed at a person: after «يا», «أنت» or «أنتي». */
export const ABUSE_INSULTS =
  "كلب كلبه كلاب حمار حماره حيوان حيوانه خنزير خنزيره وسخ وسخه قذر قذره حقير حقيره سافل سافله " +
  "زباله جزمه غبي غبيه معفن معفنه واطي واطيه خول عرص معرص لبوه لوطي ديوث";

/** «كلب» -> «ك+ل+ب+»; a doubled letter «ss» -> «s{2,}». */
const repeatable = (list: string) =>
  list.replace(/([a-z\u0621-\u064a])\1/g, "$1{2,}").replace(/([a-z\u0621-\u064a])(?!\{)/g, "$1+");

const words = (list: string) => repeatable(list).replace(/ /g, "|");

const ABUSE = new RegExp(
  ` (?:[وف]?(?:ال|بال|لل|ل|ب)?(?:${words(ABUSE_WORDS)})` +
    `|${repeatable(ABUSE_PHRASES)}` +
    `|(?:و?ي+ا+ ?|ا+ن+ت+ي* )(?:${words(ABUSE_INSULTS)})) `,
);

/** Diacritics, tatweel, zero-width and direction marks, soft hyphen. */
const INVISIBLE =
  /[\u00ad\u0610-\u061a\u061c\u0640\u064b-\u065f\u0670\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
/** Anything that is not a Latin or Arabic letter or a digit. */
const NOT_WORD = /[^a-z0-9\u00c0-\u024f\u0621-\u064a\u0660-\u0669\u0671-\u06d3\u06f0-\u06f9]+/g;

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
    .replace(NOT_WORD, " ");
  return ABUSE.test(` ${normalized} `);
}
