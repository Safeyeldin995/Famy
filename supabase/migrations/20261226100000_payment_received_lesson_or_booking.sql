-- «تم دفع الحصة أو الحجز وهو جاهز» becomes one clear sentence.
--
-- The provider's payment_received notification did not know whether the paid booking is
-- a lesson. Email, push and the in-app list all read this one notifications row, so the
-- text is fixed where it is written and not in each channel.
--
-- Lesson: an online booking, or a service in the teaching categories (tutoring, quran,
-- music, languages). Anything else is a booking.
--
-- Copy only: no change to money, statuses, recipients, RLS or grants (CREATE OR REPLACE
-- keeps them), and past notifications are not touched. The live function is patched in
-- place, fails loudly if it is not the expected version, and a re-run does nothing.

DO $do$
DECLARE
  v_fn regprocedure := 'public.notify_payment_status_change(public.payments)'::regprocedure;
  v_def text := pg_get_functiondef(v_fn);
  v_pair text[];
  v_pairs text[] := ARRAY[
    ARRAY[
      E'  v_amount_text text;\nBEGIN',
      E'  v_amount_text text;\n  v_is_lesson boolean;\nBEGIN'
    ],
    ARRAY[
      E'  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_booking.provider_id;\n',
      E'  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_booking.provider_id;\n'
      || E'  v_is_lesson := COALESCE(v_booking.service_mode, ''in_person'') = ''online'' OR EXISTS (\n'
      || E'    SELECT 1 FROM public.services s JOIN public.categories c ON c.id = s.category_id\n'
      || E'    WHERE s.id = v_booking.service_id AND c.slug IN (''tutoring'', ''quran'', ''music'', ''languages'')\n'
      || E'  );\n'
    ],
    ARRAY[
      $q$'Booking paid'$q$,
      $q$CASE WHEN v_is_lesson THEN 'Lesson paid' ELSE 'Booking paid' END$q$
    ],
    ARRAY[
      $q$'Payment is in — this booking is ready to go.'$q$,
      $q$CASE WHEN v_is_lesson THEN 'Payment is in — this lesson is ready to go.' ELSE 'Payment is in — this booking is ready to go.' END$q$
    ],
    -- Title first: the body's new text contains the title's old text.
    ARRAY[
      $q$'تم دفع الحجز وهو جاهز'$q$,
      $q$CASE WHEN v_is_lesson THEN 'تم دفع الحصة' ELSE 'تم دفع الحجز' END$q$
    ],
    ARRAY[
      $q$'تم دفع الحصة أو الحجز وهو جاهز'$q$,
      $q$CASE WHEN v_is_lesson THEN 'تم دفع الحصة وهي جاهزة' ELSE 'تم دفع الحجز وهو جاهز' END$q$
    ]
  ];
BEGIN
  IF position('v_is_lesson' IN v_def) > 0 THEN
    RETURN;
  END IF;
  FOREACH v_pair SLICE 1 IN ARRAY v_pairs LOOP
    IF position(v_pair[1] IN v_def) = 0 THEN
      RAISE EXCEPTION 'payment_received copy: expected text missing in %: %', v_fn, v_pair[1];
    END IF;
    v_def := replace(v_def, v_pair[1], v_pair[2]);
  END LOOP;
  EXECUTE v_def;
END
$do$;
