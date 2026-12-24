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
--    blocked only when aimed at a person («يا كلب»); a miss is better than
--    refusing a normal sentence.
-- 2. messages: a new BEFORE INSERT trigger refuses such a message with
--    'abusive_language' (check_violation, like 'contact_masked'). The booking's
--    own system messages are never checked: a filter must not stop a booking.
--    Messages by an admin are not checked either, so support can quote; the
--    test is has_role on the caller, as in tg_validate_booking_message.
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
  -- The lists and rules are explained in src/lib/chat/abuseFilter.ts.
  v_always text :=
    'شرموط|شرموطه|شرموطين|قحبه|قحاب|متناك|متناكه|متناكين|منيوك|منيوكه|منيوكين|نياكه|' ||
    'خولات|عاهره|عاهرات|كسمك|كسمكم|كسامك|كسختك|مص زبي|مصي زبي|' ||
    'كس ام|كس امك|كس امكم|كس امه|كس امها|كس اخت|كس اختك|كس اختكم|كسم امك|' ||
    'fuck|fucks|fucked|fucker|fuckers|fucking|fuckin|fuking|motherfucker|motherfuckers|motherfucking|' ||
    'bitch|bitches|asshole|assholes|cunt|cunts|whore|whores|slut|sluts|bastard|bastards|' ||
    'dickhead|dickheads|shit|bullshit|shithead|wanker|wankers|nigger|niggers|nigga|niggas|faggot|faggots|' ||
    'sharmota|sharmoota|sharmouta|sharmuta|metnak|metnaka|kosomak|kosomk|kos omak|5awal|ya khawal|ya kalb';
  v_phrases text :=
    'يا ابن الكلب|يا بن الكلب|يابن الكلب|يا ابن اللبوه|يابن اللبوه|ابن الوسخه|بنت الوسخه|ولاد الوسخه|' ||
    'ابن العرص|ابن الجزمه|يا ابن الحرام|يلعن دين امك|ملعون ابوك|يلعن ابوك|يلعن امك|يلعن اهلك|يلعن دينك|' ||
    'ينعل ابوك|ينعل امك|ينعل اهلك|ينعل دينك';
  v_insults text :=
    'غبي|غبيه|حقير|حقيره|سافل|سافله|لوطي|ديوث';
  v_called text :=
    'متخلف|متخلفه';
  v_alone text :=
    'وسخ|وسخه|قذر|قذره|زباله|جزمه|معفن|معفنه|واطي|واطيه|خول|عرص|معرص';
  v_animals text :=
    'كلب|كلبه|كلاب|حمار|حماره|حيوان|حيوانه|خنزير|خنزيره|لبوه|ولاد الكلب|بنت الكلب';
  v_speech constant text :=
    'قال|قالت|قالوا|قالي|قالتلي|قالها|قاله|قالتله|يقول|يقولي|يقوله|تقول|تقولي|تقوله|تقولها|نقول|' ||
    'بيقول|بيقولي|بيقوله|بيقولوا|بتقول|بتقولي|بتقوله|تقل|تقولوا|متقولش|ماتقولش|متقوليش|ماتقوليش|' ||
    'قولي|قولوا|شتم|شتمه|شتمها|شتمني|شتمته|بيشتم|شتمت|' ||
    'ينادي|بينادي|بتنادي|نادت|يناديه|بيناديه|اتقاله|يقولها|وصفه|كتبت|سمع|سمعت|بيكررها';
  v_wording constant text :=
    'كلمه|بكلمه|كلمات|معني';
  v_story constant text :=
    'قصه|القصه|حكايه|الحكايه|اغنيه|الاغنيه|غني|نغني|نشيد|النشيد|مسرحيه|المسرحيه|تمثيل|دور|دورك|دوري|' ||
    'لعبه|اللعبه|نلعب|وانا|واحنا|جحا|الاسد|الارنب|الثعلب|القطه|الفيل|القرد|الذيب|النمر|الحصان|الفلاح|' ||
    'مزرعه|المزرعه|حيوانات|الحيوانات|صوت|درس|الدرس|جمله|الجمله|ترجم|ترجمه|اعرب|اعراب|نداء|المنادي|سوره|' ||
    'اقرا|كرر|حرف|نتعلم|هنتعلم';
  v_ya constant text := 'و?ي+ا+ ?';
  v_you constant text := '[وف]?ا+ن+ت+[يو]*ا* ';
  v_or constant text := '(?:او|ولا) ';
  v_text text;
  v_said text;
  v_called_once boolean;
BEGIN
  -- Each letter may be repeated («كلللب»); a letter written twice in a list
  -- needs two or more («ss» -> «s{2,}»), so «Niger» passes.
  SELECT max(l) FILTER (WHERE n = 1), max(l) FILTER (WHERE n = 2), max(l) FILTER (WHERE n = 3),
         max(l) FILTER (WHERE n = 4), max(l) FILTER (WHERE n = 5), max(l) FILTER (WHERE n = 6)
    INTO v_always, v_phrases, v_insults, v_called, v_alone, v_animals
    FROM (
      SELECT n, pg_catalog.regexp_replace(
                  pg_catalog.regexp_replace(raw, '([a-z\u0621-\u064a])\1', '\1{2,}', 'g'),
                  '([a-z\u0621-\u064a])(?!\{)', '\1+', 'g') AS l
        FROM pg_catalog.unnest(ARRAY[
          v_always, v_phrases, v_insults, v_called, v_alone, v_animals
        ]) WITH ORDINALITY AS u(raw, n)
    ) q;
  v_called := v_insults || '|' || v_called;

  -- 1. and 2. Lower-case A-Z, one form per letter, no diacritics, tatweel,
  -- zero-width or direction marks.
  v_text := pg_catalog.regexp_replace(
    pg_catalog.translate(
      COALESCE(p_text, ''),
      'ABCDEFGHIJKLMNOPQRSTUVWXYZأإآٱةىئیؤک',
      'abcdefghijklmnopqrstuvwxyzااااهيييوك'
    ),
    '[\u00ad\u0610-\u061a\u061c\u0640\u064b-\u065f\u0670\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]',
    '', 'g');
  -- 3. Punctuation, symbols and new lines end a sentence: « | ».
  v_text := pg_catalog.regexp_replace(
    v_text,
    '[^a-z0-9\u00c0-\u024f\u0621-\u064a\u0660-\u0669\u0671-\u06d3\u06f0-\u06f9 \t\u00a0]+',
    ' | ', 'g');
  v_text := pg_catalog.regexp_replace(' ' || v_text || ' ', '[ \t\u00a0]+', ' ', 'g');

  -- 4. The rules, in the same order as the clients.
  IF v_text ~ (' [وف]?(?:ال|بال|لل|ل|ب)?(?:' || v_always || ') ') THEN
    RETURN true;
  END IF;
  IF v_text ~ (' (?:' || v_wording || ') ') THEN
    RETURN false;
  END IF;
  v_said := pg_catalog.regexp_replace(v_text, ' [وف]?(?:' || v_speech || ') (?!ايه ).*', ' ');
  IF v_said ~ (
       ' (?:(?:' || v_phrases || ')'
       || '|' || v_you || '(?:' || v_insults || ')'
       || '|' || v_ya || '(?:' || v_called || ')(?! (?:\| )?(?:و?ي+ا+|' || v_or || '))'
       || '|' || v_ya || '(?:' || v_called || '|' || v_alone || '|' || v_animals || ') (?:\| )?'
              || v_ya || '(?:' || v_called || '|' || v_alone || ')'
       || '|' || v_ya || '(?:' || v_called || '|' || v_alone || ') (?:\| )?'
              || v_ya || '(?:' || v_animals || ')) '
     ) THEN
    RETURN true;
  END IF;
  v_called_once := v_text !~ ' و?ي+ا+ (?:.* )?و?ي+ا+ ';
  IF v_called_once AND v_said ~ (' ' || v_ya || '(?:' || v_alone || ') (?!' || v_or || ')') THEN
    RETURN true;
  END IF;
  IF v_text ~ (' (?:' || v_story || ') ') THEN
    RETURN false;
  END IF;
  RETURN (v_called_once
          AND v_said ~ (' ' || v_ya || '(?:' || v_animals || ') (?:' || v_you || ')?(?:\||$)'))
      OR v_said ~ ('(?:^|\|) ' || v_you || '(?!و+ا+ط+ي+)(?:' || v_animals || '|' || v_alone
                   || '|' || v_called || ') (?:\||$)');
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
    IF public.contains_abusive_language(NEW.body)
       AND NOT COALESCE(public.has_role(auth.uid(), 'admin'), false) THEN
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
