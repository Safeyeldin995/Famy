-- Abusive-word filter for booking chat messages and public reviews.
--
-- App Store guideline 1.2 and Google Play's user content policy ask for three
-- things where people write to each other: a filter, a way to report and a way
-- to block. Reporting and blocking exist (20261125140200) and phone numbers and
-- emails are filtered (messages_block_contact); nothing filtered abusive words.
--
-- 1. public.contains_abusive_language(text): true when the text has a clearly
--    abusive Arabic, Egyptian or English word. Mirrored by
--    containsAbusiveLanguage() in src/lib/chat/abuseFilter.ts, which explains
--    the word choice; the shared cases, the word lists and a random sample are
--    compared in src/lib/db/__tests__/abusive-language-filter.test.ts.
--    Whole words only. A word that also has a normal meaning is left out or is
--    blocked only when aimed at a person («يا كلب»).
-- 2. messages: a new BEFORE INSERT trigger refuses such a message with
--    'abusive_language' (check_violation, like 'contact_masked'). The booking's
--    own system messages are never checked: a filter must not stop a booking.
-- 3. reviews: a new BEFORE INSERT OR UPDATE trigger does the same for the
--    comment and the provider's reply, only when that text is new or changed,
--    so an older review can still be hidden or updated.
--
-- New functions and triggers only: no existing function, row, RLS policy or
-- grant changes. Safe to re-run.

SET LOCAL lock_timeout = '5s';

-- Drift guard: the live chat and review code must be what this was written for.
DO $guard$
BEGIN
  IF (SELECT count(*) FROM pg_trigger t
       WHERE NOT t.tgisinternal AND t.tgenabled <> 'D' AND (
         (t.tgrelid = 'public.messages'::regclass
           AND t.tgname IN ('messages_block_contact', 'trg_messages_validate', 'trg_messages_immutable'))
         OR (t.tgrelid = 'public.reviews'::regclass AND t.tgname = 'trg_guard_review_writes'))) <> 4 THEN
    RAISE EXCEPTION 'abusive_language_filter: drift, an expected chat or review trigger is missing or disabled.';
  END IF;
  IF position('current_setting(''app.system_message_in_progress'', true) = ''on'''
              IN pg_get_functiondef('public.tg_validate_booking_message()'::regprocedure)) = 0 THEN
    RAISE EXCEPTION 'abusive_language_filter: drift, tg_validate_booking_message no longer marks system messages with app.system_message_in_progress.';
  END IF;
END
$guard$;

CREATE OR REPLACE FUNCTION public.contains_abusive_language(p_text text)
RETURNS boolean
LANGUAGE plpgsql
IMMUTABLE
PARALLEL SAFE
SET search_path = ''
AS $function$
DECLARE
  -- Always abusive. May follow «و ف» and «ال بال لل ل ب».
  v_words text :=
    'شرموط شرموطه شرموطين شراميط قحبه قحاب متناك متناكه متناكين منيوك منيوكه منيوكين نياكه ' ||
    'خولات عاهره عاهرات كسمك كسمكم كسامك كسختك ' ||
    'fuck fucks fucked fucker fuckers fucking fuckin fuking motherfucker motherfuckers motherfucking ' ||
    'bitch bitches asshole assholes cunt cunts whore whores slut sluts bastard bastards ' ||
    'dickhead dickheads shit bullshit shithead wanker wankers nigger niggers nigga niggas faggot faggots ' ||
    'sharmota sharmoota sharmouta sharmuta metnak metnaka kosomak kosomk 5awal';
  -- Abusive as a phrase, separated by «|».
  v_phrases text :=
    'كس ام|كس امك|كس امكم|كس امه|كس امها|كس اخت|كس اختك|كس اختكم|كسم امك|' ||
    'يا ابن الكلب|يابن الكلب|ابن كلب|بنت كلب|بنت الكلب|ولاد الكلب|ولاد كلب|' ||
    'ابن الوسخه|ابن وسخه|بنت الوسخه|ولاد الوسخه|ابن الحرام|ولاد الحرام|ابن العرص|' ||
    'يا ابن اللبوه|يابن اللبوه|ابن لبوه|ابن الجزمه|يا متخلف|يا متخلفه|' ||
    'يلعن ابوك|يلعن امك|يلعن اهلك|يلعن دين|يلعن دينك|ينعل ابوك|ينعل امك|ينعل اهلك|ينعل دين|ينعل دينك|' ||
    'ملعون ابوك|ميتين امك|ميتين اهلك|مص زبي|مصي زبي|kos omak|ya kalb|ya khawal';
  -- Abusive only when aimed at a person: after «يا», «أنت» or «أنتي».
  v_insults text :=
    'كلب كلبه كلاب حمار حماره حيوان حيوانه خنزير خنزيره وسخ وسخه قذر قذره حقير حقيره سافل سافله ' ||
    'زباله جزمه غبي غبيه معفن معفنه واطي واطيه خول عرص معرص لبوه لوطي ديوث';
  v_lists text[];
  v_text text;
BEGIN
  -- Each letter may be repeated («كلللب»); a letter written twice in a list
  -- needs two or more («ss» -> «s{2,}»), so «Niger» passes.
  SELECT array_agg(
           pg_catalog.regexp_replace(
             pg_catalog.regexp_replace(l, '([a-z\u0621-\u064a])\1', '\1{2,}', 'g'),
             '([a-z\u0621-\u064a])(?!\{)', '\1+', 'g')
           ORDER BY n)
    INTO v_lists
    FROM pg_catalog.unnest(ARRAY[
      pg_catalog.replace(v_words, ' ', '|'), v_phrases, pg_catalog.replace(v_insults, ' ', '|')
    ]) WITH ORDINALITY AS u(l, n);

  -- 1. Lower-case A-Z and one form per letter.
  v_text := pg_catalog.translate(
    COALESCE(p_text, ''),
    'ABCDEFGHIJKLMNOPQRSTUVWXYZأإآٱةىئیؤک',
    'abcdefghijklmnopqrstuvwxyzااااهيييوك'
  );
  -- 2. Remove diacritics, tatweel, zero-width and direction marks.
  v_text := pg_catalog.regexp_replace(
    v_text,
    '[\u00ad\u0610-\u061a\u061c\u0640\u064b-\u065f\u0670\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]',
    '', 'g');
  -- 3. Everything that is not a letter or a digit becomes one space.
  v_text := ' ' || pg_catalog.regexp_replace(
    v_text,
    '[^a-z0-9\u00c0-\u024f\u0621-\u064a\u0660-\u0669\u0671-\u06d3\u06f0-\u06f9]+',
    ' ', 'g') || ' ';
  -- 4. Whole words only.
  RETURN v_text ~ (
    ' (?:[وف]?(?:ال|بال|لل|ل|ب)?(?:' || v_lists[1] || ')'
    || '|' || v_lists[2]
    || '|(?:و?ي+ا+ ?|ا+ن+ت+ي* )(?:' || v_lists[3] || ')) '
  );
END
$function$;

COMMENT ON FUNCTION public.contains_abusive_language(text) IS
  'True when the text has a clearly abusive word (whole words only). Mirrored by src/lib/chat/abuseFilter.ts.';

CREATE OR REPLACE FUNCTION public.tg_block_abusive_language()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
BEGIN
  IF TG_TABLE_NAME = 'messages' THEN
    -- The booking's own system messages: same switch as tg_validate_booking_message.
    IF pg_catalog.current_setting('app.system_message_in_progress', true) = 'on' THEN
      RETURN NEW;
    END IF;
    IF public.contains_abusive_language(NEW.body) THEN
      RAISE EXCEPTION 'abusive_language' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
  END IF;

  -- reviews: only text that is new or changed.
  IF (TG_OP = 'INSERT' OR NEW.comment IS DISTINCT FROM OLD.comment)
     AND public.contains_abusive_language(NEW.comment) THEN
    RAISE EXCEPTION 'abusive_language' USING ERRCODE = 'check_violation';
  END IF;
  IF (TG_OP = 'INSERT' OR NEW.provider_reply IS DISTINCT FROM OLD.provider_reply)
     AND public.contains_abusive_language(NEW.provider_reply) THEN
    RAISE EXCEPTION 'abusive_language' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END
$function$;

REVOKE ALL ON FUNCTION public.contains_abusive_language(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tg_block_abusive_language() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS messages_block_abuse ON public.messages;
CREATE TRIGGER messages_block_abuse
  BEFORE INSERT ON public.messages
  FOR EACH ROW EXECUTE FUNCTION public.tg_block_abusive_language();

DROP TRIGGER IF EXISTS trg_reviews_block_abuse ON public.reviews;
CREATE TRIGGER trg_reviews_block_abuse
  BEFORE INSERT OR UPDATE ON public.reviews
  FOR EACH ROW EXECUTE FUNCTION public.tg_block_abusive_language();
