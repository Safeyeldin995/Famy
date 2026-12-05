-- Arabic copy in clear Modern Standard Arabic (PO decision, Dec 2026).
--
-- All Arabic UI copy (admin, website, app, emails and notifications) is now
-- clear, simple MSA instead of Egyptian dialect: no tashkeel, no trailing
-- periods. This migration rewrites the Arabic notification titles/bodies and
-- user-facing error messages that live inside SQL functions, plus the dialect
-- names of the catalog cancellation reasons and payment-method instructions.
-- No logic, signature or grant changes.
--
-- Each function is patched in place from its live definition. A pair replaces
-- the exact quoted literal 'old' with 'new'. When 'old' is missing, 'new' must
-- already be there (re-run), otherwise the migration fails loudly. RAW: pairs
-- drop a trailing '.' after Arabic text and are skipped when already applied.
-- CREATE OR REPLACE keeps the existing grants. Past notifications are not
-- touched: they are stored history.

DO $do$
DECLARE
  r record;
  pair text[];
  v_def text;
  v_new text;
  v_old_q text;
  v_new_q text;
BEGIN
  FOR r IN
    SELECT fn, array_agg(ARRAY[old_text, new_text] ORDER BY ord) AS pairs
      FROM (VALUES
    (1, 'admin_review_price_change(uuid,text,text)', 'RAW:''الخدمة'') || ''.''', '''الخدمة'')'),
    (2, 'admin_set_provider_service_status(uuid,text,text)', 'RAW:''الخدمة المطلوبة'') || ''.''', '''الخدمة المطلوبة'')'),
    (3, 'process_due_reminders()', 'RAW:ELSE '''' END || ''.''', 'ELSE '''' END'),
    (4, '_student_parent_link_notify_removed(uuid,uuid,uuid)', ' شال بياناتك كولي أمر على فامي', ' أزال بياناتك بصفتك ولي أمره على فامي'),
    (5, '_student_parent_link_notify_removed(uuid,uuid,uuid)', 'لو ده مش متوقع، كلم دعم فامي من التطبيق', 'إذا لم تكن تتوقع ذلك، فتواصل مع دعم فامي من التطبيق'),
    (6, 'admin_create_provider_warning(uuid,text)', 'فامي بعتتلك إنذار جودة: ', 'أرسلت إليك فامي إنذار جودة: '),
    (7, 'admin_decide_first_lesson_guarantee(uuid,boolean,text,text)', 'راجعنا طلب ضمان أول حصة ومش هنقدر نرجع فلوس الحصة دي، ولو عندك سؤال كلم الدعم', 'راجعنا طلب ضمان أول حصة ولا يمكننا إعادة ثمن هذه الحصة، وإذا كان لديك سؤال فتواصل مع الدعم'),
    (8, 'admin_decide_first_lesson_guarantee(uuid,boolean,text,text)', 'رجعنالك فلوس الحصة في المحفظة', 'أعدنا ثمن الحصة إلى محفظتك'),
    (9, 'admin_decide_first_lesson_guarantee(uuid,boolean,text,text)', 'رجعنالك ', 'أعدنا إليك '),
    (10, 'admin_decide_first_lesson_guarantee(uuid,boolean,text,text)', ' ج.م في محفظتك من أول حصة مع المدرس، وتقدر تستخدمهم في أي حجز جاي', ' ج.م في محفظتك من أول حصة مع المدرس، ويمكنك استخدامها في أي حجز قادم'),
    (11, 'admin_mark_provider_settlement_settled(uuid,text,text,text)', 'اتسجلت التسوية', 'تم تسجيل التسوية'),
    (12, 'admin_mark_provider_settlement_settled(uuid,text,text,text)', 'اتسجلت تسويتك الأسبوعية', 'تم تسجيل تسويتك الأسبوعية'),
    (13, 'admin_provider_onboarding_action(uuid,text,text,text,text)', 'اتوافق على طلبك! بقيت ظاهر للعملاء', 'تمت الموافقة على طلبك، وأصبحت ظاهرا للعملاء'),
    (14, 'admin_provider_onboarding_action(uuid,text,text,text,text)', '. اتوافق على: ', '، والمعتمد: '),
    (15, 'admin_provider_onboarding_action(uuid,text,text,text,text)', '، وغيرهم', '، وغيرها'),
    (16, 'admin_provider_onboarding_action(uuid,text,text,text,text)', 'طلبك ماتقبلش.', 'لم يقبل طلبك'),
    (17, 'admin_provider_onboarding_action(uuid,text,text,text,text)', 'طلبك ماتقبلش', 'لم يقبل طلبك'),
    (18, 'admin_provider_onboarding_action(uuid,text,text,text,text)', 'طلبك محتاج شوية تعديلات.', 'يحتاج طلبك إلى بعض التعديلات'),
    (19, 'admin_provider_onboarding_action(uuid,text,text,text,text)', 'طلبك محتاج تعديل', 'يحتاج طلبك إلى تعديل'),
    (20, 'admin_refund_booking_to_wallet(uuid,numeric,text,text)', 'رجعنالك فلوس في المحفظة', 'أعدنا مبلغا إلى محفظتك'),
    (21, 'admin_refund_booking_to_wallet(uuid,numeric,text,text)', 'رجعنالك ', 'أعدنا إليك '),
    (22, 'admin_refund_booking_to_wallet(uuid,numeric,text,text)', '، وتقدر تستخدمهم في أي حجز جاي', '، ويمكنك استخدامها في أي حجز قادم'),
    (23, 'admin_reverse_first_lesson_guarantee(uuid,text,text)', 'اتخصم ', 'خصم '),
    (24, 'admin_reverse_first_lesson_guarantee(uuid,text,text)', ' ج.م من محفظتك. السبب: ', ' ج.م من محفظتك، والسبب: '),
    (25, 'admin_review_online_price_change(uuid,text,text)', 'اتوافق على سعر الحصة الأونلاين لـ ', 'تمت الموافقة على سعر الحصة الأونلاين لـ '),
    (26, 'admin_review_online_price_change(uuid,text,text)', '. السعر الجديد: ', '، والسعر الجديد: '),
    (27, 'admin_review_online_price_change(uuid,text,text)', ' ج.م.', ' ج.م'),
    (28, 'admin_review_online_price_change(uuid,text,text)', 'اتوافق على تغيير السعر الأونلاين', 'تمت الموافقة على تغيير السعر الأونلاين'),
    (29, 'admin_review_online_price_change(uuid,text,text)', 'ماتوافقش على تغيير سعر الحصة الأونلاين لـ ', 'لم تتم الموافقة على تغيير سعر الحصة الأونلاين لـ '),
    (30, 'admin_review_online_price_change(uuid,text,text)', '. السبب: ', '، والسبب: '),
    (31, 'admin_review_online_price_change(uuid,text,text)', 'تغيير السعر الأونلاين ماتوافقش عليه', 'لم تتم الموافقة على تغيير السعر الأونلاين'),
    (32, 'admin_review_price_change(uuid,text,text)', 'اتوافق على تغيير سعر ', 'تمت الموافقة على تغيير سعر '),
    (33, 'admin_review_price_change(uuid,text,text)', '. السعر الجديد للعملاء: ', '، والسعر الجديد للعملاء: '),
    (34, 'admin_review_price_change(uuid,text,text)', ' ج.م.', ' ج.م'),
    (35, 'admin_review_price_change(uuid,text,text)', 'اتوافق على تغيير السعر', 'تمت الموافقة على تغيير السعر'),
    (36, 'admin_review_price_change(uuid,text,text)', 'ماتوافقش على تغيير سعر ', 'لم تتم الموافقة على تغيير سعر '),
    (37, 'admin_review_price_change(uuid,text,text)', ' السبب: ', '، والسبب: '),
    (38, 'admin_review_price_change(uuid,text,text)', 'تغيير السعر ماتوافقش عليه', 'لم تتم الموافقة على تغيير السعر'),
    (39, 'admin_review_teaching_capability(uuid,text,text)', 'اتوافق على المادة والمراحل اللي اخترتها.', 'تمت الموافقة على المادة والمراحل التي اخترتها'),
    (40, 'admin_review_teaching_capability(uuid,text,text)', 'اتوافق على المادة', 'تمت الموافقة على المادة'),
    (41, 'admin_review_teaching_capability(uuid,text,text)', 'المادة دي ماتقبلتش. كلم الدعم عشان تعرف السبب.', 'لم تقبل هذه المادة، تواصل مع الدعم لمعرفة السبب'),
    (42, 'admin_review_teaching_capability(uuid,text,text)', 'المادة ماتقبلتش', 'لم تقبل المادة'),
    (43, 'admin_review_teaching_group(uuid[],text,text)', 'اتوافق على المادة والمراحل اللي اخترتها.', 'تمت الموافقة على المادة والمراحل التي اخترتها'),
    (44, 'admin_review_teaching_group(uuid[],text,text)', 'اتوافق على المادة', 'تمت الموافقة على المادة'),
    (45, 'admin_review_teaching_group(uuid[],text,text)', 'المادة دي ماتقبلتش. كلم الدعم عشان تعرف السبب.', 'لم تقبل هذه المادة، تواصل مع الدعم لمعرفة السبب'),
    (46, 'admin_review_teaching_group(uuid[],text,text)', 'المادة ماتقبلتش', 'لم تقبل المادة'),
    (47, 'admin_revoke_student_link(uuid,text)', 'اتلغى ربط ولي الأمر', 'تم إلغاء ربط ولي الأمر'),
    (48, 'admin_revoke_student_link(uuid,text)', 'الإدارة لغت بيانات ولي الأمر في حسابك', 'ألغت الإدارة بيانات ولي الأمر في حسابك'),
    (49, 'admin_revoke_student_link(uuid,text)', 'الإدارة لغت ربط ولي الأمر للطالب ', 'ألغت الإدارة ربط ولي الأمر بالطالب '),
    (50, 'admin_section_review_notification_copy(text,text)', 'الاشخاص اللي نسألهم عن شغلك', 'الأشخاص الذين نسألهم عن عملك'),
    (51, 'admin_section_review_notification_copy(text,text)', 'فئات اعمار رعاية الاطفال', 'الفئات العمرية لرعاية الأطفال'),
    (52, 'admin_section_review_notification_copy(text,text)', 'مواعيد الشغل والمناطق', 'مواعيد العمل والمناطق'),
    (53, 'admin_section_review_notification_copy(text,text)', 'محتاجين تعديل: ', 'مطلوب تعديل: '),
    (54, 'admin_section_review_notification_copy(text,text)', '. السبب: ', '، والسبب: '),
    (55, 'admin_section_review_notification_copy(text,text)', ' دوس هنا علشان تضيف شخص تاني او تعدل المراجع.', '، اضغط هنا لإضافة شخص آخر أو تعديل المراجع'),
    (56, 'admin_section_review_notification_copy(text,text)', ' دوس هنا علشان تعدل مواد التدريس.', '، اضغط هنا لتعديل مواد التدريس'),
    (57, 'admin_section_review_notification_copy(text,text)', ' دوس هنا علشان ترفع المستندات من جديد.', '، اضغط هنا لرفع المستندات من جديد'),
    (58, 'admin_section_review_notification_copy(text,text)', ' دوس هنا علشان تكمل التعديل.', '، اضغط هنا لإكمال التعديل'),
    (59, 'admin_send_test_notification(text)', 'إشعار تجربة من فامي', 'إشعار تجريبي من فامي'),
    (60, 'admin_send_test_notification(text)', 'لو وصلك الإشعار ده يبقى الإشعارات شغالة عندك', 'إذا وصلك هذا الإشعار فالإشعارات تعمل لديك'),
    (61, 'admin_set_provider_service_status(uuid,text,text)', 'اتوافق على خدمة ', 'تمت الموافقة على خدمة '),
    (62, 'admin_set_provider_service_status(uuid,text,text)', 'اتوافق على الخدمة', 'تمت الموافقة على الخدمة'),
    (63, 'admin_set_provider_service_status(uuid,text,text)', 'ماتوافقش على خدمة ', 'لم تتم الموافقة على خدمة '),
    (64, 'admin_set_provider_service_status(uuid,text,text)', ' السبب: ', '، والسبب: '),
    (65, 'admin_set_provider_service_status(uuid,text,text)', 'الخدمة ماتقبلتش', 'لم تقبل الخدمة'),
    (66, 'admin_wallet_adjust(uuid,text,numeric,text,text,uuid,text)', 'اتخصم من رصيد محفظتك', 'خصم مبلغ من رصيد محفظتك'),
    (67, 'admin_wallet_adjust(uuid,text,numeric,text,text,uuid,text)', 'اتخصم ', 'خصم '),
    (68, 'admin_wallet_adjust(uuid,text,numeric,text,text,uuid,text)', ' ج.م من محفظتك. السبب: ', ' ج.م من محفظتك، والسبب: '),
    (69, 'admin_wallet_category_label(text)', 'رد فلوس حصة', 'رد ثمن حصة'),
    (70, 'advance_student_grades()', ' بقى في ', ' أصبح في '),
    (71, 'advance_student_grades()', '، صح؟', '؟'),
    (72, 'advance_student_grades()', 'بقيت في ', 'هل أصبحت في '),
    (73, 'claim_first_lesson_guarantee(uuid,text)', 'طلبك وصلنا وبنراجعه', 'وصلنا طلبك ونراجعه'),
    (74, 'claim_first_lesson_guarantee(uuid,text)', 'طلب ضمان أول حصة وصل فريقنا، وهنبلغك أول ما نراجعه', 'وصل طلب ضمان أول حصة إلى فريقنا، وسنبلغك فور مراجعته'),
    (75, 'claim_first_lesson_guarantee(uuid,text)', 'رجعنالك فلوس الحصة في المحفظة', 'أعدنا ثمن الحصة إلى محفظتك'),
    (76, 'claim_first_lesson_guarantee(uuid,text)', 'رجعنالك ', 'أعدنا إليك '),
    (77, 'claim_first_lesson_guarantee(uuid,text)', ' ج.م في محفظتك من أول حصة مع المدرس، وتقدر تستخدمهم في أي حجز جاي', ' ج.م في محفظتك من أول حصة مع المدرس، ويمكنك استخدامها في أي حجز قادم'),
    (78, 'expire_pending_bookings()', 'لم ترد في الوقت المحدد. تم إلغاء الطلب.', 'لم ترد في الوقت المحدد، فتم إلغاء الطلب'),
    (79, 'notify_payment_status_change(payments)', 'الحجز اتدفع وجاهز', 'تم دفع الحجز وهو جاهز'),
    (80, 'notify_payment_status_change(payments)', 'الحصة/الحجز اتدفع وجاهز.', 'تم دفع الحصة أو الحجز وهو جاهز'),
    (81, 'notify_payment_status_change(payments)', 'تم تأكيد دفع حجزك.', 'تم تأكيد دفع حجزك'),
    (82, 'notify_payment_status_change(payments)', 'لم يتم قبول إيصال إنستاباي.', 'لم يقبل إيصال إنستاباي'),
    (83, 'process_due_reminders()', 'الحصة الأونلاين هتبدأ قريب', 'تبدأ الحصة الأونلاين قريبا'),
    (84, 'process_due_reminders()', 'الحصة الأونلاين هتبدأ بعد حوالي 10 دقايق. اضغط للدخول.', 'تبدأ الحصة الأونلاين بعد نحو 10 دقائق، اضغط للدخول'),
    (85, 'process_lesson_report_reminders()', 'الأهل مستنيين يعرفوا اتحفظ واتراجع إيه', 'ينتظر الأهل معرفة ما حفظ وما روجع'),
    (86, 'process_lesson_report_reminders()', 'الأهل مستنيين تعرفهم اتعلمتوا إيه والواجب', 'ينتظر الأهل معرفة ما تعلمتموه والواجب'),
    (87, 'provider_save_teaching_group(uuid,uuid,uuid,uuid[],integer,integer,text)', 'بنراجع المادة والمراحل اللي ضفتها. هيوصلك إشعار لما نخلص.', 'نراجع المادة والمراحل التي أضفتها، وسيصلك إشعار عند الانتهاء'),
    (88, 'provider_settlement_notify_after_entry(uuid)', 'رصيدك المستحق للمنصة قرب يوصل للحد، حول المبلغ عشان تفضل تستقبل طلبات', 'اقترب رصيدك المستحق لفامي من الحد، حول المبلغ لتستمر في استقبال الطلبات'),
    (89, 'provider_settlement_notify_after_entry(uuid)', 'وصلت لحد الرصيد المستحق للمنصة، حول المبلغ عشان تقدر تستقبل طلبات جديدة', 'وصلت إلى حد الرصيد المستحق لفامي، حول المبلغ لتتمكن من استقبال طلبات جديدة'),
    (90, 'provider_settlement_notify_after_entry(uuid)', 'وصلت لحد الرصيد', 'وصلت إلى حد الرصيد'),
    (91, 'recover_card_refund_overpay(uuid,text,uuid)', 'استرجاع: اترد على الكارت كمان', 'استرجاع: أعيد المبلغ إلى البطاقة أيضا'),
    (92, 'recover_card_refund_overpay(uuid,text,uuid)', 'اتخصم ', 'خصم '),
    (93, 'recover_card_refund_overpay(uuid,text,uuid)', ' ج.م من محفظتك لأن فلوس الحصة دي رجعتلك على الكارت كمان', ' ج.م من محفظتك لأن ثمن هذه الحصة أعيد إلى بطاقتك أيضا'),
    (94, 'register_parent_guardian_contact(text,text)', ' ضافك كولي أمر على فامي', ' أضافك وليا لأمره على فامي'),
    (95, 'register_parent_guardian_contact(text,text)', 'تمام أو اختار «ده مش ابني» لو الطالب مش ابنك', 'اختر «حسنا»، أو «ليس ابني» إذا لم يكن الطالب ابنك'),
    (96, 'run_provider_weekly_settlements()', 'اتعملت تسوية أسبوعية، شوف تفاصيلها في الأرباح', 'تمت تسوية أسبوعية، واطلع على تفاصيلها في الأرباح'),
    (97, 'settle_online_session_absence(uuid,text)', 'المدرس ماحضرش الحصة', 'لم يحضر المدرس الحصة'),
    (98, 'settle_online_session_absence(uuid,text)', 'رجعنالك ', 'أعدنا إليك '),
    (99, 'settle_online_session_absence(uuid,text)', ' ج.م في محفظة فامي، وفريق فامي هيراجع اللي حصل', ' ج.م في محفظة فامي، وسيراجع فريق فامي ما حدث'),
    (100, 'settle_online_session_absence(uuid,text)', 'الحصة اتقفلت، وفريق فامي هيراجع اللي حصل', 'أغلقت الحصة، وسيراجع فريق فامي ما حدث'),
    (101, 'settle_online_session_absence(uuid,text)', 'ماحضرتش الحصة', 'لم تحضر الحصة'),
    (102, 'settle_online_session_absence(uuid,text)', 'السيستم سجل إنك ماحضرتش الحصة دي، فلوس الحصة رجعت للطالب وفريق فامي هيراجع اللي حصل', 'سجل النظام أنك لم تحضر هذه الحصة، وأعيد ثمنها إلى الطالب، وسيراجع فريق فامي ما حدث'),
    (103, 'settle_online_session_absence(uuid,text)', 'الحصة ماتمتش', 'لم تتم الحصة'),
    (104, 'settle_online_session_absence(uuid,text)', 'إنت والمدرس ماحضرتوش الحصة، فرجعنالك ', 'لم تحضر أنت والمدرس الحصة، فأعدنا إليك '),
    (105, 'settle_online_session_absence(uuid,text)', 'إنت والمدرس ماحضرتوش الحصة، فالحصة اتلغت', 'لم تحضر أنت والمدرس الحصة، فألغيت الحصة'),
    (106, 'settle_online_session_absence(uuid,text)', 'إنت والطالب ماحضرتوش الحصة، فالحصة اتلغت وفريق فامي هيراجع اللي حصل', 'لم تحضر أنت والطالب الحصة، فألغيت الحصة، وسيراجع فريق فامي ما حدث'),
    (107, 'settle_online_session_absence(uuid,text)', 'اتخصم ', 'خصم '),
    (108, 'settle_online_session_absence(uuid,text)', ' ج.م رسوم عدم حضور للمدرس، ورجعنالك ', ' ج.م رسوم عدم حضور للمدرس، وأعدنا إليك '),
    (109, 'settle_online_session_absence(uuid,text)', 'الحصة اتقفلت عشان ماحضرتش', 'أغلقت الحصة لأنك لم تحضر'),
    (110, 'settle_online_session_absence(uuid,text)', 'الطالب ماحضرش الحصة', 'لم يحضر الطالب الحصة'),
    (111, 'settle_online_session_absence(uuid,text)', 'هتاخد ', 'ستحصل على '),
    (112, 'settle_online_session_absence(uuid,text)', ' ج.م رسوم عدم الحضور، وفريق فامي هيراجع اللي حصل', ' ج.م رسوم عدم الحضور، وسيراجع فريق فامي ما حدث'),
    (113, 'settle_online_session_absence(uuid,text)', 'الحصة اتقفلت وفريق فامي هيراجع اللي حصل', 'أغلقت الحصة، وسيراجع فريق فامي ما حدث'),
    (114, 'submit_lesson_report(uuid,text,text,text,jsonb,text,text,text)', ' وصل', ' جاهز'),
    (115, 'submit_lesson_report(uuid,text,text,text,jsonb,text,text,text)', 'تقرير الحفظ بتاعك وصل', 'تقرير حفظك جاهز'),
    (116, 'submit_lesson_report(uuid,text,text,text,jsonb,text,text,text)', 'تقرير حصتك وصل', 'تقرير حصتك جاهز'),
    (117, 'submit_lesson_report(uuid,text,text,text,jsonb,text,text,text)', 'شوف المحفظ كتب إيه عن الحفظ والمراجعة', 'اطلع على ما كتبه المحفظ عن الحفظ والمراجعة'),
    (118, 'submit_lesson_report(uuid,text,text,text,jsonb,text,text,text)', 'شوف المدرس كتب إيه عن الحصة والواجب', 'اطلع على ما كتبه المدرس عن الحصة والواجب'),
    (119, 'tg_booking_cancellation_notify_customer()', 'طلبك اتلغى', 'تم إلغاء طلبك'),
    (120, 'tg_booking_cancellation_notify_customer()', 'طلب الحصة اتلغى ومفيش أي رسوم، لأن المدرس لسه ماكانش قبل', 'تم إلغاء طلب الحصة دون أي رسوم، لأن المدرس لم يكن قد قبله بعد'),
    (121, 'tg_booking_cancellation_notify_customer()', 'طلب الحجز اتلغى ومفيش أي رسوم، لأن مقدم الخدمة لسه ماكانش قبل', 'تم إلغاء طلب الحجز دون أي رسوم، لأن مقدم الخدمة لم يكن قد قبله بعد'),
    (122, 'tg_booking_cancellation_notify_customer()', 'الحجز اتلغى، ورسوم الإلغاء ', 'تم إلغاء الحجز، ورسوم الإلغاء '),
    (123, 'tg_booking_cancellation_notify_customer()', 'الحجز اتلغى ومفيش رسوم إلغاء', 'تم إلغاء الحجز دون رسوم إلغاء'),
    (124, 'tg_booking_cancellation_notify_customer()', 'الحجز اتلغى', 'تم إلغاء الحجز'),
    (125, 'tg_booking_notify()', 'طلبك اتبعت', 'تم إرسال طلبك'),
    (126, 'tg_booking_notify()', 'طلب الحصة اتبعت للمدرس، وهنبلغك أول ما يقبل وبعدها تدفع عشان تتأكد الحصة', 'أرسل طلب الحصة إلى المدرس، وسنبلغك فور قبوله، ثم تدفع لتأكيد الحصة'),
    (127, 'tg_booking_notify()', 'طلب الحجز اتبعت، وهنبلغك أول ما مقدم الخدمة يقبل', 'تم إرسال طلب الحجز، وسنبلغك فور قبول مقدم الخدمة'),
    (128, 'tg_booking_notify()', 'المدرس قبل طلبك، ادفع دلوقتي عشان تتأكد الحصة', 'قبل المدرس طلبك، ادفع الآن لتأكيد الحصة'),
    (129, 'tg_booking_notify()', 'مزود الخدمة في الطريق إليك', 'مقدم الخدمة في الطريق إليك'),
    (130, 'tg_booking_notify()', 'مزود الخدمة في طريقه إلى موقعك.', 'مقدم الخدمة في طريقه إلى موقعك'),
    (131, 'tg_booking_notify()', 'وصل مزود الخدمة', 'وصل مقدم الخدمة'),
    (132, 'tg_booking_notify()', 'أبلغ مزود الخدمة بوصوله. يرجى تأكيد الوصول في التطبيق.', 'أبلغ مقدم الخدمة بوصوله، أكد الوصول في التطبيق'),
    (133, 'tg_booking_notify()', 'أكد العميل وصولك. يمكنك بدء الخدمة.', 'أكد العميل وصولك، ويمكنك بدء الخدمة'),
    (134, 'tg_booking_notify()', 'خدمتك جارية الآن.', 'خدمتك جارية الآن'),
    (135, 'tg_booking_notify()', 'مقدم الخدمة قال إن الخدمة خلصت، ولو مفيش مشكلة الحجز هيتقفل لوحده بعد ', 'أفاد مقدم الخدمة بانتهاء الخدمة، وإذا لم تكن هناك مشكلة فسيغلق الحجز تلقائيا بعد '),
    (136, 'tg_booking_notify()', 'الحجز خلص لوحده', 'اكتمل الحجز تلقائيا'),
    (137, 'tg_booking_notify()', 'الحجز اتقفل لوحده عشان مفيش مشكلة اتبلغ عنها', 'أغلق الحجز تلقائيا لعدم الإبلاغ عن أي مشكلة'),
    (138, 'tg_booking_notify()', 'الحجز اتقفل لوحده عشان العميل مبلغش عن مشكلة', 'أغلق الحجز تلقائيا لأن العميل لم يبلغ عن مشكلة'),
    (139, 'tg_booking_notify()', 'أكد العميل اكتمال الخدمة.', 'أكد العميل اكتمال الخدمة'),
    (140, 'tg_booking_notify()', 'اعترض العميل على إتمام هذا الحجز. سيقوم فريقنا بمراجعته.', 'اعترض العميل على إتمام هذا الحجز، وسيراجعه فريقنا'),
    (141, 'tg_booking_notify()', 'أبلغ العميل بأنك لم تحضر لهذا الحجز.', 'أبلغ العميل بأنك لم تحضر لهذا الحجز'),
    (142, 'tg_booking_notify()', 'أبلغ مزود الخدمة بأنك لم تكن متاحًا لهذا الحجز.', 'أبلغ مقدم الخدمة بأنك لم تكن متاحا لهذا الحجز'),
    (143, 'tg_booking_notify()', 'لم يتم قبول طلب حجزك. يرجى تجربة مزود خدمة أو موعد آخر.', 'لم يقبل طلب حجزك، جرب مقدم خدمة أو موعدا آخر'),
    (144, 'tg_booking_notify()', 'الطلب اتلغى', 'تم إلغاء الطلب'),
    (145, 'tg_booking_notify()', 'العميل لغى الطلب قبل ما ترد عليه', 'ألغى العميل الطلب قبل أن ترد عليه'),
    (146, 'tg_booking_notify()', 'العميل لغى الحجز ده', 'ألغى العميل هذا الحجز'),
    (147, 'tg_booking_notify()', 'تم إلغاء حجزك.', 'تم إلغاء حجزك'),
    (148, 'tg_booking_review_request_notify()', 'قولنا رأيك في الخدمة', 'أخبرنا برأيك في الخدمة'),
    (149, 'tg_booking_review_request_notify()', 'قيم الخدمة وساعد عائلات تانية تختار بثقة.', 'قيم الخدمة وساعد العائلات الأخرى على الاختيار بثقة'),
    (150, 'tg_booking_time_window_guard()', 'تقدر تطلب انهاء الجلسة بعد % دقيقة', 'يمكنك طلب إنهاء الحصة بعد % دقيقة'),
    (151, 'tg_booking_time_window_guard()', 'تقدر تعلن الوصول قبل بداية الجلسة بساعتين', 'يمكنك إعلان الوصول قبل بداية الموعد بساعتين'),
    (152, 'tg_booking_time_window_guard()', 'تقدر تعلن انك في الطريق قبل بداية الجلسة بساعتين', 'يمكنك إعلان أنك في الطريق قبل بداية الموعد بساعتين'),
    (153, 'tg_booking_time_window_guard()', 'تقدر تنهي الجلسة بعد % دقيقة', 'يمكنك إنهاء الحصة بعد % دقيقة'),
    (154, 'tg_booking_time_window_guard()', 'ميعاد الجلسة خلص ومش تقدر تعلن الوصول', 'انتهى الموعد ولا يمكنك إعلان الوصول'),
    (155, 'tg_booking_time_window_guard()', 'ميعاد الجلسة خلص ومش تقدر تعلن انك في الطريق', 'انتهى الموعد ولا يمكنك إعلان أنك في الطريق'),
    (156, 'tg_chat_message_notify()', 'أرسل فريق دعم فامي رسالة بخصوص هذا الحجز.', 'أرسل فريق دعم فامي رسالة بخصوص هذا الحجز'),
    (157, 'tg_chat_message_notify()', 'لديك رسالة جديدة من العميل.', 'لديك رسالة جديدة من العميل'),
    (158, 'tg_chat_message_notify()', 'لديك رسالة جديدة من مزود الخدمة.', 'لديك رسالة جديدة من مقدم الخدمة'),
    (159, 'tg_customer_wallet_credit_notify()', 'تم إضافة رصيد للمحفظة', 'أضيف رصيد إلى محفظتك'),
    (160, 'tg_customer_wallet_credit_notify()', 'اتضاف ', 'أضيف '),
    (161, 'tg_customer_wallet_credit_notify()', ' جنيه لمحفظتك. رصيدك متاح تستخدمه في أي حجز جاي على فامي.', ' جنيه إلى محفظتك، ويمكنك استخدام رصيدك في أي حجز قادم على فامي'),
    (162, 'tg_notify_tutor_demand_on_capability()', 'فيه محفظ متاح دلوقتي', 'يوجد محفظ متاح الآن'),
    (163, 'tg_notify_tutor_demand_on_capability()', 'فيه محفظ مناسب لطلبك انضم دلوقتي، احجز حصة التحفيظ', 'انضم الآن محفظ مناسب لطلبك، احجز حصة التحفيظ'),
    (164, 'tg_notify_tutor_demand_on_capability()', 'فيه مدرس متاح دلوقتي', 'يوجد مدرس متاح الآن'),
    (165, 'tg_notify_tutor_demand_on_capability()', 'فيه مدرس مناسب لطلبك انضم دلوقتي، احجز حصتك', 'انضم الآن مدرس مناسب لطلبك، احجز حصتك')
      ) AS t(ord, fn, old_text, new_text)
     GROUP BY fn
  LOOP
    v_def := pg_get_functiondef(('public.' || r.fn)::regprocedure);
    v_new := v_def;
    FOREACH pair SLICE 1 IN ARRAY r.pairs LOOP
      IF left(pair[1], 4) = 'RAW:' THEN
        v_new := replace(v_new, substr(pair[1], 5), pair[2]);
        CONTINUE;
      END IF;
      v_old_q := quote_literal(pair[1]);
      v_new_q := quote_literal(pair[2]);
      IF position(v_old_q IN v_new) > 0 THEN
        v_new := replace(v_new, v_old_q, v_new_q);
      ELSIF position(v_new_q IN v_new) = 0 THEN
        RAISE EXCEPTION 'msa copy: literal % not found in %', v_old_q, r.fn;
      END IF;
    END LOOP;
    IF v_new <> v_def THEN
      EXECUTE v_new;
    END IF;
  END LOOP;
END
$do$;

-- Catalog wording (admin-editable). Only rows still holding the old dialect text change.
UPDATE public.cancellation_reasons AS c
   SET name_ar = v.new_text
  FROM (VALUES
    ('الميعاد مش مناسب', 'الموعد غير مناسب'),
    ('سبب تاني', 'سبب آخر'),
    ('مقدم الخدمة مردش في الوقت', 'لم يرد مقدم الخدمة في الوقت المحدد'),
    ('اتلغى بطلب العميل (الدعم)', 'ألغي بطلب العميل (الدعم)'),
    ('اتلغى بطلب مقدم الخدمة (الدعم)', 'ألغي بطلب مقدم الخدمة (الدعم)'),
    ('سبب تاني (الدعم)', 'سبب آخر (الدعم)'),
    ('مش هقدر في الميعاد ده', 'لا أستطيع الحضور في هذا الموعد'),
    ('مش عارف أوصل للعميل', 'لا أستطيع الوصول إلى العميل'),
    ('خططي اتغيرت', 'تغيرت خططي'),
    ('لقيت حد تاني', 'وجدت مقدم خدمة آخر'),
    ('السعر مش مناسب', 'السعر غير مناسب')
  ) AS v(old_text, new_text)
 WHERE c.name_ar = v.old_text;

UPDATE public.payment_methods AS m
   SET instructions_ar = v.new_text
  FROM (VALUES
    ('ادفع كاش لمقدم الخدمة بعد ما الخدمة تخلص', 'ادفع نقدا لمقدم الخدمة بعد انتهاء الخدمة'),
    ('حول المبلغ على إنستاباي وارفع صورة الإيصال، وفريق فامي هيراجعه', 'حول المبلغ عبر إنستاباي وارفع صورة الإيصال، وسيراجعه فريق فامي')
  ) AS v(old_text, new_text)
 WHERE m.instructions_ar = v.old_text;
