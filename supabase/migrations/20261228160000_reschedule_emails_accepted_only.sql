-- Reschedule emails only when the booking time actually changes (accepted).
-- In-app notifications unchanged for request / reject / cancel; accept notifies both parties.

CREATE OR REPLACE FUNCTION public.famy_email_preference_for_type(p_type text)
RETURNS text
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_type IN (
      'booking_confirmed', 'booking_request', 'booking_declined', 'booking_expired',
      'booking_cancelled', 'booking_cancelled_by_you', 'payment_received',
      'wallet_credited', 'wallet_lesson_refund', 'lesson_report_ready',
      'reschedule_accepted'
    ) THEN 'booking_email'
    WHEN p_type IN ('booking_reminder') THEN 'reminder_email'
    WHEN p_type IN (
      'provider_onboarding_approved', 'provider_onboarding_needs_changes',
      'provider_onboarding_rejected'
    ) THEN 'provider_email'
    WHEN p_type = 'admin_test' THEN 'always'
    ELSE NULL
  END;
$$;
REVOKE ALL ON FUNCTION public.famy_email_preference_for_type(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.famy_email_preference_for_type(text) TO authenticated, service_role;

CREATE OR REPLACE FUNCTION public.tg_reschedule_notify()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public'
AS $function$
DECLARE
  v_booking RECORD;
  v_provider_user uuid;
  v_recipient uuid;
  v_other uuid;
  v_type text;
  v_title_en text;
  v_title_ar text;
  v_body_en text;
  v_body_ar text;
  v_link text;
  v_admin boolean := false;
BEGIN
  SELECT * INTO v_booking FROM public.bookings WHERE id = NEW.booking_id;
  SELECT profile_id INTO v_provider_user FROM public.providers WHERE id = v_booking.provider_id;

  IF TG_OP = 'INSERT' THEN
    IF NEW.requested_by = v_booking.customer_id THEN
      v_recipient := v_provider_user;
    ELSE
      v_recipient := v_booking.customer_id;
    END IF;
    v_type := 'reschedule_requested';
    v_title_en := 'Reschedule requested';
    v_title_ar := 'طلب تغيير موعد';
    v_body_en := 'The other party proposed a new time for your booking.';
    v_body_ar := 'طلب الطرف الآخر موعدا جديدا لحجزك';

  ELSIF TG_OP = 'UPDATE' AND NEW.status IS DISTINCT FROM OLD.status THEN
  v_admin :=
      NEW.responded_by IS NOT NULL
      AND NEW.responded_by IS DISTINCT FROM v_booking.customer_id
      AND NEW.responded_by IS DISTINCT FROM v_provider_user;

    IF NEW.status = 'accepted' THEN
      v_type := 'reschedule_accepted';
      IF NEW.requested_by = v_booking.customer_id THEN
        v_other := v_provider_user;
      ELSE
        v_other := v_booking.customer_id;
      END IF;

      IF v_admin THEN
        v_recipient := NEW.requested_by;
        v_title_en := 'New time accepted';
        v_title_ar := 'تم قبول الموعد الجديد';
        v_body_en := 'Your proposed time was accepted. The booking has been updated.';
        v_body_ar := 'تم تحديث موعد حجزك';
        IF v_recipient = v_booking.customer_id THEN
          v_link := '/booking/' || NEW.booking_id;
        ELSE
          v_link := '/pro/booking/' || NEW.booking_id;
        END IF;
        INSERT INTO public.notifications (
          user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
          payload, deep_link, booking_id
        )
        VALUES (
          v_recipient, v_type, 'booking', v_title_en, v_body_en,
          v_title_en, v_title_ar, v_body_en, v_body_ar,
          jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
          v_link, NEW.booking_id
        );

        v_recipient := v_other;
        v_title_en := 'Booking time changed';
        v_title_ar := 'تم تغيير موعد الحجز';
        v_body_en := 'The time for your booking has changed.';
        v_body_ar := 'تم تغيير موعد حجزك';
        IF v_recipient = v_booking.customer_id THEN
          v_link := '/booking/' || NEW.booking_id;
        ELSE
          v_link := '/pro/booking/' || NEW.booking_id;
        END IF;
        INSERT INTO public.notifications (
          user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
          payload, deep_link, booking_id
        )
        VALUES (
          v_recipient, v_type, 'booking', v_title_en, v_body_en,
          v_title_en, v_title_ar, v_body_en, v_body_ar,
          jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
          v_link, NEW.booking_id
        );
        RETURN NEW;
      END IF;

      v_recipient := NEW.requested_by;
      v_title_en := 'New time accepted';
      v_title_ar := 'تم قبول الموعد الجديد';
      v_body_en := 'Your proposed time was accepted. The booking has been updated.';
      v_body_ar := 'تم تحديث موعد حجزك';
      IF v_recipient = v_booking.customer_id THEN
        v_link := '/booking/' || NEW.booking_id;
      ELSE
        v_link := '/pro/booking/' || NEW.booking_id;
      END IF;
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
        payload, deep_link, booking_id
      )
      VALUES (
        v_recipient, v_type, 'booking', v_title_en, v_body_en,
        v_title_en, v_title_ar, v_body_en, v_body_ar,
        jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
        v_link, NEW.booking_id
      );

      v_recipient := v_other;
      v_title_en := 'Booking time changed';
      v_title_ar := 'تم تغيير موعد الحجز';
      v_body_en := 'The time for your booking has changed.';
      v_body_ar := 'تم تغيير موعد حجزك';
      IF v_recipient = v_booking.customer_id THEN
        v_link := '/booking/' || NEW.booking_id;
      ELSE
        v_link := '/pro/booking/' || NEW.booking_id;
      END IF;
      INSERT INTO public.notifications (
        user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
        payload, deep_link, booking_id
      )
      VALUES (
        v_recipient, v_type, 'booking', v_title_en, v_body_en,
        v_title_en, v_title_ar, v_body_en, v_body_ar,
        jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
        v_link, NEW.booking_id
      );
      RETURN NEW;
    ELSIF NEW.status = 'rejected' THEN
      v_type := 'reschedule_rejected';
      IF v_admin THEN
        IF NEW.requested_by = v_booking.customer_id THEN
          v_other := v_provider_user;
        ELSE
          v_other := v_booking.customer_id;
        END IF;
        v_recipient := NEW.requested_by;
        v_title_en := 'New time declined';
        v_title_ar := 'تم رفض الموعد الجديد';
        v_body_en := 'Your proposed time was declined. The booking time has not changed.';
        v_body_ar := 'بقي موعد حجزك كما هو';
        IF v_recipient = v_booking.customer_id THEN
          v_link := '/booking/' || NEW.booking_id;
        ELSE
          v_link := '/pro/booking/' || NEW.booking_id;
        END IF;
        INSERT INTO public.notifications (
          user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
          payload, deep_link, booking_id
        )
        VALUES (
          v_recipient, v_type, 'booking', v_title_en, v_body_en,
          v_title_en, v_title_ar, v_body_en, v_body_ar,
          jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
          v_link, NEW.booking_id
        );

        v_recipient := v_other;
        v_title_en := 'Reschedule request declined';
        v_title_ar := 'تم رفض طلب تغيير الموعد';
        v_body_en := 'Your booking time has not changed.';
        v_body_ar := 'بقي موعد حجزك كما هو';
        IF v_recipient = v_booking.customer_id THEN
          v_link := '/booking/' || NEW.booking_id;
        ELSE
          v_link := '/pro/booking/' || NEW.booking_id;
        END IF;
        INSERT INTO public.notifications (
          user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
          payload, deep_link, booking_id
        )
        VALUES (
          v_recipient, v_type, 'booking', v_title_en, v_body_en,
          v_title_en, v_title_ar, v_body_en, v_body_ar,
          jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
          v_link, NEW.booking_id
        );
        RETURN NEW;
      END IF;
      v_recipient := NEW.requested_by;
      v_title_en := 'New time declined';
      v_title_ar := 'تم رفض الموعد الجديد';
      v_body_en := 'Your proposed time was declined. The booking time has not changed.';
      v_body_ar := 'بقي موعد حجزك كما هو';
    ELSIF NEW.status = 'cancelled' THEN
      IF NEW.requested_by = v_booking.customer_id THEN
        v_recipient := v_provider_user;
      ELSE
        v_recipient := v_booking.customer_id;
      END IF;
      v_type := 'reschedule_cancelled';
      v_title_en := 'Reschedule request cancelled';
      v_title_ar := 'تم إلغاء طلب تغيير الموعد';
      v_body_en := 'The reschedule request was withdrawn. The booking time has not changed.';
      v_body_ar := 'بقي موعد حجزك كما هو';
    END IF;
  END IF;

  IF v_recipient IS NOT NULL AND v_type IS NOT NULL THEN
    IF v_recipient = v_booking.customer_id THEN
      v_link := '/booking/' || NEW.booking_id;
    ELSE
      v_link := '/pro/booking/' || NEW.booking_id;
    END IF;

    INSERT INTO public.notifications (
      user_id, type, category, title, body, title_en, title_ar, body_en, body_ar,
      payload, deep_link, booking_id
    )
    VALUES (
      v_recipient, v_type, 'booking', v_title_en, v_body_en,
      v_title_en, v_title_ar, v_body_en, v_body_ar,
      jsonb_build_object('booking_id', NEW.booking_id, 'request_id', NEW.id),
      v_link, NEW.booking_id
    );
  END IF;

  RETURN NEW;
END;
$function$;