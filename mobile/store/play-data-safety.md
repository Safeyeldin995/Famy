# Google Play — Data safety (draft)

Complete the [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469) in Play Console. This draft reflects **current mobile + backend behavior**, last checked against the code on 24 December 2026; file names in the tables say where. Adjust if server collection changes.

## Summary for users

- Data is **collected** to run accounts, bookings, payments, chat, and provider verification  
- Data is **not sold**  
- **Encryption in transit**: HTTPS to Famy APIs and Supabase  
- **Deletion**: in-app account deletion flow + https://famyeg.com/account/delete  

## Data types

In the form, a company that only processes data for Famy (the list under "Third-party processors") does not count as **Shared**; Google calls it a service provider.

| Data type | Collected? | Shared? | Purpose | Optional? | Code |
| --- | --- | --- | --- | --- | --- |
| **Name** | Yes | With matched provider/customer for bookings | Account, bookings, chat | Required for account | `email-signup.tsx`, `ProviderApplyFlow.tsx`, `FamilyMemberForm.tsx` |
| **Password** | Yes (hashed by Supabase Auth; never readable by staff) | No | Sign-in | Required | `passwordSetup.ts` |
| **Phone number** | Yes | With counterparty for active bookings | Auth (OTP), contact | Required | `firebasePhone.ts`, `contactPhoneVerify.ts` |
| **Email** | If email or Google/Apple sign-in, or added to the profile; parent or guardian email for students aged 12–17 when required | As needed for auth and guardian contact | Sign-in, guardian link | Optional (phone auth available) | `customerEmailAuth.ts`, `oauth.ts`, `studentParentLinkQueries.ts` |
| **Date of birth** | Yes: online-lesson students (including 12–17), family members, providers | Family member's age: with the matched provider | Age check, booking | Required for online lessons, family members and providers | `FamilyMemberAgeField.tsx`, `ProviderApplyFlow.tsx`, `book/[providerId].tsx` |
| **Gender** (form: Personal info → Other info) | Yes: chosen at sign-up, in the provider application, and for a family member | A picture that shows it, with the other party | Default account picture, elder-care matching | Required at sign-up and for providers; optional for family members | `email-signup.tsx`, `oauth-setup.tsx`, `ProviderApplyFlow.tsx`, `FamilyMemberForm.tsx` |
| **Curriculum and school level** (form: Personal info → Other info) | Yes: for a family member and in a school-tutoring request | With the matched provider | Finding the right teacher | Optional; required to book school tutoring | `FamilyMemberForm.tsx`, `BookingEducation.tsx` |
| **Phone number (guardian)** | When required for students 12–17 | Guardian link and booking contact | Guardian contact | Context-dependent | `studentParentLinkQueries.ts` |
| **Emergency contact and doctor** (name and phone of another person) | Yes, for a family member | With the matched provider | Safety during a visit | Optional | `FamilyMemberForm.tsx` |
| **Referees** (name, phone, relationship) | Yes, from providers; readable only by that provider and Famy staff | No | Provider verification | Optional | `SetupItemForm.tsx` |
| **User IDs** | Yes (account ID) | No: goes to a processor (Expo, then Google or Apple) only with a push notification | Account, notifications | Required | `lib/session.tsx`, `push.tsx` |
| **Address** | Yes | With provider for service | Booking fulfillment | Required for booking | `AddressEditor.tsx` |
| **Precise location (lat/long)** | Yes: whenever a service address is saved (GPS **or** manual pin on the map), and when the customer asks Famy to come to an area it does not serve yet (the pin of that address is sent with the request) | No (third parties) | App functionality: save service address, map pin, booking fulfillment; choosing the next areas | **Required** to save a service address (valid coordinates on submit); the area request is optional | `LocationPicker.tsx`, `AddressEditor.tsx`, `AreaComingSoonCard.tsx` |
| **Approximate location** | Yes: Google Analytics works out the city or region from the IP address, without the phone's location permission | No: Google Analytics is a processor | Analytics | Required for usage | `analytics.ts` (collected by the Firebase SDK itself) |
| **Photos** | Yes (user uploads) | Stored on Famy; admins/providers per policy | Profile, payment proof, provider ID docs | Optional except where required | `CustomerProfilePhoto.tsx`, `PaymentBlock.tsx`, `DocumentUploadCard.tsx` |
| **Other documents** | Yes (providers / payment PDFs) | Reviewed per policy | Verification, payment proof | Context-dependent | `DocumentUploadCard.tsx`, `CredentialsEditor.tsx`, `PaymentBlock.tsx` |
| **Calendar / booking info** | Yes | Between customer and provider | Service scheduling | Required for bookings | `bookingQueries.ts` |
| **Messages** (form: Messages → Other in-app messages) | Yes | Between booking parties | Chat | Optional | `chatQueries.ts` |
| **Other user-generated content** | Yes: provider bio and experience, booking and access notes, reviews and replies, lesson reports, support requests and disputes, reports about a user or a message | Bio and reviews are public; notes and lesson reports are between the booking parties; support requests go to Famy staff only | App functionality, support, safety | Optional | `pro-profile-edit.tsx`, `CredentialsEditor.tsx`, `bookingQueries.ts`, `journeyQueries.ts`, `LessonReportCard.tsx`, `caseQueries.ts`, `ugcQueries.ts` |
| **Purchase history** | Yes (booking payments, wallet) | No: Paymob is a processor | Payments, support | Required for paid bookings | `PaymentBlock.tsx`, `walletQueries.ts` |
| **Earnings and unpaid fees** (form: Financial info → Other financial info) | Yes: a provider's earnings, cash-booking commission and settlements; a customer's unpaid cancellation fees | No | Paying providers, collecting fees | Required | `settlementQueries.ts`, `debtQueries.ts` |
| **Payout account** (form: Financial info → User payment info) | Yes, from providers: bank account, phone wallet or InstaPay address | No | Paying providers | Needed to be paid | `payoutQueries.ts` |
| **Payment card numbers** | **No in app** | Entered on Paymob hosted flow when paying online | Online payment | User choice | `paymobNative.ts` |
| **App interactions** | Yes | No: Google Analytics is a processor | Product analytics (funnel events, no ads) | Required for usage | `analytics.ts` |
| **Device or other IDs** | Yes: push token; Firebase installation ID and Analytics app-instance ID; the Maps SDK's own identifier; Sentry's random installation ID. No advertising ID | No: Expo, Google and Sentry are processors (Google also uses the Maps identifier for its own services, see "Third-party processors") | Notifications, analytics, app functionality (maps), diagnostics | Push token: optional (push opt-in); the others: required | `push.tsx`, `analytics.ts`, `MapSurface.tsx`, `sentry.ts` |
| **Crash logs / diagnostics** | Yes (when `EXPO_PUBLIC_SENTRY_DSN` is set in the build) | No: Sentry is a processor | Stability, error diagnosis | Required for production diagnostics | `sentry.ts` |
| **Health info: family member** | Yes: allergies and medical notes; for an older person also conditions, medicines and mobility (all but mobility need a consent tick) | With the matched provider, from acceptance until the booking ends | Booking safety / care context | Optional | `FamilyMemberForm.tsx` |
| **Health info: elder-care visit** | Yes: blood pressure, sugar, temperature, pulse, medicines given, general condition, notes; written by the caregiver | With the customer who booked; the notification can say that the older person needs a doctor | Follow-up of the visit | Readings optional | `ElderVisitReportCard.tsx` |

The files are under `mobile/src`. What the Google SDKs collect by themselves is listed by Google: [Firebase](https://firebase.google.com/docs/android/play-data-disclosure) and [Maps](https://developers.google.com/maps/documentation/android-sdk/play-data-disclosure).

### Service address coordinates

- Saving a service address stores **latitude and longitude** for the pinned location, not only a text label.
- Coordinates come from **“use my location”** *or* from **manually moving the pin** on the map (`LocationPicker` → `AddressEditor`); denying GPS does **not** avoid coordinate collection if the user still saves an address.
- **Not collected in the background** — only while the user is actively placing or editing an address (foreground map flow).
- Used for **app functionality** (matching, routing context, booking fulfillment with the saved address).
- Outside the areas Famy serves, a customer can ask Famy to come there; the pin of the address is saved with that request (`AreaComingSoonCard.tsx`), and only that customer and Famy staff can read it.
- **Not shared with third parties** for advertising; address details needed for an active booking are shared with the matched provider as part of fulfillment, not sold.

### Firebase Analytics (Google Analytics for Firebase)

- **Collected:** App interaction events (e.g. booking started, payment completed) via `@react-native-firebase/analytics`, and by the SDK itself: the app-instance ID, the device model, and the approximate location from the IP address.
- **Purpose:** Analytics only — product funnel measurement; **not** used for ads or profiling for advertising.
- **Shared:** **No.** Google Analytics is a processor: Google handles the data for Famy under the Firebase terms. **Not sold**. This holds only while data sharing with "Google products & services" is off in Google Analytics (Admin → Account details): check it before sending the form.
- **Advertising ID:** Disabled in `mobile/firebase.json`; the Android `AD_ID`, `ACCESS_ADSERVICES_AD_ID` and `ACCESS_ADSERVICES_ATTRIBUTION` permissions are blocked in `app.config.js`.
- **User-identifying params:** Event payloads must not include names, phone numbers, or account identifiers (current implementation follows this).
- **Play form:** Declare **App activity → App interactions**, **Location → Approximate location** and **Device or other IDs** as collected, not shared, purpose Analytics, not used for advertising.

### Family / children and target audience

- **Open question for the Product Owner: target age 18+ only, or students from 12 too?** Today a student from 12 can have an account, book online lessons and pay, while the store listing says 18 and over. Do not fill in the target audience before the answer; the facts are in `docs/launch/go-live-checklist.md`, section 7. The answer may also change the age lines in `listing.*.md` and `apple-privacy.md`.
- In both cases the app stores **children's data entered by a parent** (name, date of birth or age, allergy and medical notes). Declare it under Personal info, Health info and App activity as described above, and make sure the privacy policy says it plainly.
- Not collected: contacts, advertising ID, background location, SMS or call logs. Camera is used for live lessons and for photographing ID documents (provider onboarding).
- Sign-in methods: phone, email and password, and Google; Apple on iPhone only. Facebook is off (`docs/launch/activation.md`).

- Customers may enter **family member name, date of birth/age, relationship, gender**, and optional health/access notes, emergency contact and doctor for childcare, tutoring and elder-care bookings.
- Declared in privacy policy; not used for third-party advertising in the reviewed app.

### Provider verification

- Government **ID images** and related documents uploaded during provider onboarding; visible to authorized Famy staff per product rules (not copied here).

## Third-party processors (not sold)

- **Supabase** — auth (phone), database, storage, realtime  
- **Firebase Auth** — phone sign-in / OTP delivery (phone number to Google)  
- **Paymob** — card wallet checkout (hosted flow)  
- **LiveKit** — live audio/video for online lessons (ephemeral; not recorded)  
- **Sentry** — crash, error and performance diagnostics, with the device model, system and app version. Errors caught in the app's JavaScript have passwords, codes, phone numbers and emails removed before sending (`src/lib/sentry/scrub-core.ts`); a native crash is sent by Sentry's own Android or iOS code and does not pass that filter
- **Expo** — push notification delivery (device push token, the notification text and the account ID it is for; Expo passes the notification to Google or Apple)
- **Google Maps** — map display for service addresses. The Maps SDK also sends Google its own random identifier, the IP address, the device model and its crash details, which Google uses to improve its services
- **Google (Firebase Analytics)** — app interaction events (see above)
- **Vercel** — the website and the app's server (`/api/...` on famyeg.com)
- **Resend** — emails: address, name and the notification or booking text, and the parent's email for a student under 18 (`notificationEmailWorker.server.ts`, `parentGuardianEmail.server.ts`)
- **Vercel AI Gateway and Anthropic (Claude)** — Arabic/English translation of text people write: provider bio, preparation notes, education, experience and certificate titles, reviews and replies, and lesson reports, which can be about a child (`src/lib/translation/translator.server.ts`). Chat, booking notes and health data are not sent

## Security practices (typical answers)

- Data encrypted in transit: **Yes**  
- Users can request deletion: **Yes** (in-app + web URL)  
- Data handled per privacy policy: **Yes** (link in listing)

## Permissions alignment

See [permissions.md](./permissions.md). No background location.

The camera is used in two places: during a live online lesson (LiveKit), and when a provider photographs a document (`DocumentUploadCard.tsx`); that photo is stored, see **Photos**. The microphone is used only during a live online lesson. Lesson audio and video are streamed live between the student and the teacher and are **not recorded or stored** by Famy. In the Play form, select **Audio → Voice or sound recordings** and **Photos and videos → Videos** as **collected**, then mark both as **processed ephemerally**, required (not optional), purpose **App functionality**, not shared. Google requires ephemeral off-device processing to be declared in the form; it is only hidden from the public Data safety label.
