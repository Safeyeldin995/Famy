# خطوات الايفون

## الجزء الاول: خطواتك انت

اعملهم بالترتيب. الملفات والمفاتيح السرية تتحط في الصفحات المكتوبة هنا بس، ومتبعتهاش في الشات.
كل ملف `.p8` بينزل مرة واحدة: احفظه. لما تحتاجه افتحه بـ Notepad ودوس Ctrl+A ثم Ctrl+C، عشان السطر الاول والاخير يتنسخوا كمان.

**صفحة اسرار GitHub** (هنرجع لها كذا مرة): https://github.com/Safeyeldin995/Famy/settings/secrets/actions/new
اكتب الاسم زي ما هو في خانة Name، والقيمة في Secret، ودوس Add secret.

1. **افتح حساب المطورين**
   - لازم التحقق بخطوتين (Two-Factor Authentication) يكون شغال على حساب Apple بتاعك.
   - قبل الدفع هتختار نوع الحساب:
     - **Individual**: باسمك انت. اسمك القانوني هيظهر في App Store كبائع التطبيق.
     - **Organization**: باسم الشركة. محتاج شركة مسجلة رسمي ورقم D-U-N-S بتاعها.
   - لو مش متاكد، ابعتلنا اختيارك قبل ما تدفع.
   - ادخل https://developer.apple.com/programs/enroll/ وكمل التسجيل والدفع، واستنى ايميل التفعيل.
   - ادخل https://developer.apple.com/account ولو ظهرت اتفاقية وافق عليها.

2. **Team ID** (مش سر)
   - في https://developer.apple.com/account انزل لـ Membership details وانسخ **Team ID** (10 حروف وارقام).
   - ابعتهولي في الشات.

3. **سجل التطبيق عند Apple**
   - ادخل https://developer.apple.com/account/resources/identifiers/add/bundleId واختار App IDs ثم App.
   - Description: `Famy`. اختار Explicit واكتب `com.famy.app`.
   - علم على **Associated Domains** و **Push Notifications** و **Sign In with Apple**.
   - دوس Continue ثم Register.

4. **اعمل صفحة التطبيق**
   - ادخل https://appstoreconnect.apple.com/apps ودوس + ثم New App.
   - Platform: iOS. Name: `فامي`. Primary Language: Arabic. Bundle ID: `com.famy.app`. SKU: `famy-ios`. User Access: Full Access.
   - لو الاسم محجوز قولي ومتختارش اسم تاني.
   - من App Information انسخ الرقم اللي اسمه **Apple ID** (مش سر) وابعتهولي في الشات.

5. **مفتاح رفع النسخ**
   - ادخل https://appstoreconnect.apple.com/access/integrations/api. لو ظهر Request Access دوس عليه ووافق.
   - من Team Keys دوس Generate API Key. الاسم `Famy EAS` والصلاحية **Admin**. بعدها دوس Download.
   - حط في اسرار GitHub:
     - `ASC_API_KEY_P8`: كل اللي في الملف
     - `ASC_API_KEY_ID`: ال Key ID اللي جنب المفتاح
     - `ASC_API_ISSUER_ID`: ال Issuer ID اللي فوق الجدول

6. **مفتاح الاشعارات**
   - ادخل https://developer.apple.com/account/resources/authkeys/add. الاسم `Famy Push`.
   - علم على Apple Push Notifications service (APNs) ودوس Configure: اختار Sandbox & Production و Team Scoped. كمل ثم Download.
   - حط في اسرار GitHub: `APNS_KEY_P8` (كل اللي في الملف) و `APNS_KEY_ID` (ال Key ID).
   - سيب الملف عندك، هنحتاجه في خطوة 8.

7. **مفتاح الدخول بـ Apple**
   - من نفس الصفحة https://developer.apple.com/account/resources/authkeys/add اعمل مفتاح تاني اسمه `Famy Sign In`.
   - علم على Sign in with Apple ودوس Configure واختار `com.famy.app`. كمل ثم Download.
   - ادخل https://vercel.com/dashboard ثم مشروع Famy ثم Settings ثم Environment Variables، واختار Production وعلم على Sensitive، وضيف:
     - `APPLE_PRIVATE_KEY`: كل اللي في الملف
     - `APPLE_KEY_ID`: ال Key ID

8. **Firebase**
   - ادخل https://console.firebase.google.com وافتح مشروع فامي، ثم Project settings ثم General.
   - لو مفيش تطبيق iOS دوس Add app ثم iOS واكتب `com.famy.app` ودوس Register app.
   - نزل `GoogleService-Info.plist`، افتحه بـ Notepad ودوس Ctrl+A ثم Ctrl+C، وحطه في اسرار GitHub باسم `GOOGLE_SERVICES_PLIST`.
   - من تبويب Cloud Messaging، عند APNs Authentication Key دوس Upload في Development وفي Production: ارفع ملف خطوة 6 واكتب ال Key ID وال Team ID.

9. **مفتاح الخريطة**
   - ادخل https://console.cloud.google.com/apis/library/maps-ios-backend.googleapis.com، اختار نفس مشروع خريطة الاندرويد، ودوس Enable. لو طلب منك دفع او كارت جديد وقف وقولي.
   - ادخل https://console.cloud.google.com/google/maps-apis/credentials واعمل API key جديد.
   - في Application restrictions اختار iOS apps وضيف `com.famy.app`. في API restrictions اختار Maps SDK for iOS ودوس Save.
   - حط المفتاح في اسرار GitHub باسم `GOOGLE_MAPS_IOS_API_KEY`.

10. **Supabase**
    - ادخل https://supabase.com/dashboard/project/mjhkaiabfnzewprcnojp/auth/providers وافتح Apple.
    - شغله، وفي Client IDs اكتب `com.famy.app`، وسيب Secret Key فاضي، ودوس Save.

11. **قولي "خلصت"**، وانا هكمل واقولك لما النسخة تبقى جاهزة.

12. **جرب على الايفون**
    - نزل TestFlight من https://apps.apple.com/app/testflight/id899247664 وافتحه بنفس حساب Apple.
    - هتلاقي فامي هناك. دوس Install وجرب: الدخول بـ Apple، الدخول بـ Google، رقم موبايل جديد، الخريطة، اشعار، وحصة اونلاين بالكاميرا.

---

## الجزء التاني: شغل الفريق بعد كل خطوة

Workflow: [Mobile iOS (TestFlight)](../../.github/workflows/mobile-ios.yml). It stops with a clear message when a secret or an id is missing.

| بعد خطوة | الفريق يعمل ايه | التاكد |
|---|---|---|
| 2 | يحط Team ID في `mobile/eas.json` مكان `REPLACE_WITH_APPLE_TEAM_ID`، وفي Vercel Production: `APPLE_APP_LINK_TEAM_ID` و `APPLE_TEAM_ID` بنفس القيمة و `APPLE_CLIENT_ID` = `com.famy.app` | بعد ال redeploy: https://famyeg.com/.well-known/apple-app-site-association فيه `<TEAM_ID>.com.famy.app` |
| 4 | يحط رقم التطبيق في `mobile/eas.json` مكان `REPLACE_WITH_APP_STORE_CONNECT_APP_ID` | `grep REPLACE_WITH mobile/eas.json` مفيهوش سطر iOS |
| 7 | redeploy للموقع عشان مفاتيح Apple الاربعة تشتغل | حذف حساب تجريبي داخل بـ Apple يشيل فامي من اعدادات Apple ID في الايفون |
| 10 | يتاكد ان `famy://auth/callback**` موجود في Supabase Redirect URLs (go-live-checklist بند 5) | الدخول بـ Google يرجع للتطبيق |
| 11 | يشغل ال workflow بـ `setup` + `production` مرة واحدة: بيعمل الشهادة وال profile ومفتاح الاشعارات ويحفظ ملف Firebase ومفتاح الخريطة في EAS | اخر سطور ال log: `ready for com.famy.app` و `Expo push key: added` |
| 11 | بعد ما كل اصلاحات التطبيق تخلص والمراجعة تعدي: `build` + `production` مرة واحدة | صفحة البناء على expo.dev خضرا |
| 11 | بعد ما البناء يخلص: `submit`. بيتاكد الاول ان النسخة كاملة ومش هتقفل عند الفتح. وبعدها يضيف حساب صاحب المنتج في TestFlight internal testers لو مش مضاف | النسخة ظاهرة في TestFlight |
| 12 | يصلح اللي يظهر، ثم الصور والخصوصية وملاحظات المراجعة من `mobile/store/`، ثم Submit for Review بموافقة صاحب المنتج | |

Notes for the team:

- **If `setup` fails on Apple's side**, the documented fallback is `npx eas-cli@27.10.0 build --platform ios --profile production` from `mobile/` in a terminal, signed in to Expo and Apple, with `GoogleService-Info.plist` in `mobile/`. Answer yes to each question.
- **`submit` looks only at the newest production build**: if that one failed or is still running, it stops, even when an older one is good. Start a new `build` first.
- **If the framework check stops the submit** (expo/expo#53204, `ReactNativeDependencies.framework` missing): nothing was sent. The workaround in that issue is `ios.buildReactNativeFromSource: true` with `ios.usePrecompiledModules: false` in `expo-build-properties`. It does not install as is with Google Maps on iOS (`pod install`: "statically linked binaries: GoogleMaps.xcframework"), because Expo ignores `forceStaticLinking` in that mode. It installs without the iOS Maps key, so it also needs `MapSurface.tsx` to use Apple Maps on iPhone. Check the Expo plan first: a source build is much longer, and the free plan stops at 45 minutes (2 hours on paid plans).
- **`postinstall` patches one line of React Native Firebase** (`mobile/scripts/patch-rnfb-auth-podspec.mjs`) until a release includes the fix for their issue #9438.
- **Internal install without TestFlight** (`preview` profile): register the iPhones with `eas device:create` from a terminal signed in to Expo, run `setup` + `production`, then `setup` + `preview`, then `build` + `preview`. TestFlight is simpler and is the default.
- **Sign in with Apple is turned on for iOS builds only** (`build.*.ios.env` in `mobile/eas.json`). Android and the website need a Services ID and a secret that expires every six months, so they stay off.
- **Do not set** `EXPO_PUBLIC_OAUTH_PROVIDERS` or `EXPO_PUBLIC_APPLE_SIGNIN_READY` in the EAS environments: they would also change Android.
- **Before the build**, run `npx expo-doctor` in `mobile/`. On 2026-12-23 it reported 10 packages behind the SDK 58 patch versions.
