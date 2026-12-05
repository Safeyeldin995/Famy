# Store listing / وصف المتجر

## العربية

- **اسم التطبيق:** فامي
- **وصف قصير (أقل من 80 حرفا):** احجز جليسة أطفال أو مدرس خصوصي، وتابع الحجز والدفع من مكان واحد
- **الفئة المقترحة:** نمط الحياة (Lifestyle)
- **كلمات مفتاحية:** فامي، جليسة أطفال، دروس خصوصية، مدرس خصوصي، حجز

### الوصف الكامل

تساعدك فامي على العثور على جليسات أطفال ومدرسين في مناطق الخدمة المتاحة داخل التطبيق، اختر مقدم الخدمة والوقت والعنوان المناسب، وتابع طلب الحجز من التطبيق

يمكنك التواصل مع مقدم الخدمة في محادثة الحجز، ومراجعة تفاصيل الخدمة، وترك تقييم بعد انتهاء الحجز، وتشمل طرق الدفع المعروضة حسب الخدمة والإعدادات الدفع النقدي، وإنستاباي مع رفع إثبات التحويل، والدفع بالبطاقة عبر صفحة Paymob، ويمكن لمقدم الخدمة إدارة طلباته ومواعيده وملفه من التطبيق نفسه

تحدد إعدادات التطبيق وقت الحجز الخدمات المتاحة ومناطقها وطرق الدفع

## English

- **App name:** Famy
- **Short description (under 80 characters):** Book babysitters and tutors, manage bookings and payments in one app
- **Suggested category:** Lifestyle
- **Keywords:** Famy, babysitter, tutoring, tutor, booking

### Full description

Famy helps you find babysitters and tutors in the service areas available in the app. Choose a provider, time and address, then follow your booking request in the app.

You can chat within a booking, review service details and leave a rating after a completed booking. Available payment methods, depending on the service and current settings, include cash, InstaPay with transfer-proof upload, and card checkout on Paymob's hosted page. Providers can manage requests, availability and their profiles in the same app.

Availability, service areas and payment methods are determined by the app's live settings at booking time.

## Evidence / المصادر

- Service and area settings: [booking queries](../../mobile/src/lib/bookingQueries.ts), [address screen](../../mobile/src/app/%28customer%29/addresses/new.tsx).
- Booking/chat/reviews: [booking flow](../../mobile/src/app/%28customer%29/book/[providerId].tsx), [chat queries](../../mobile/src/lib/chatQueries.ts), [review mutation](../../mobile/src/lib/bookingQueries.ts).
- Payment choices and Paymob: [payment block](../../mobile/src/ui/PaymentBlock.tsx), [hosted checkout](../../mobile/src/lib/mobilePayments.ts).
