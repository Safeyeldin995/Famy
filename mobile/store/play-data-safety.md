# Google Play — Data safety (draft)

Complete the [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469) in Play Console. This draft reflects **current mobile + backend behavior** as of the store-readiness pass. Adjust if server collection changes.

## Summary for users

- Data is **collected** to run accounts, bookings, payments, chat, and provider verification  
- Data is **not sold**  
- **Encryption in transit**: HTTPS to Famy APIs and Supabase  
- **Deletion**: in-app account deletion flow + https://famyeg.com/account/delete  

## Data types

| Data type | Collected? | Shared? | Purpose | Optional? |
| --- | --- | --- | --- | --- |
| **Name** | Yes | With matched provider/customer for bookings | Account, bookings, chat | Required for account |
| **Password** | Yes (hashed by Supabase Auth; never readable by staff) | No | Sign-in | Required |
| **Phone number** | Yes | With counterparty for active bookings | Auth (OTP), contact | Required |
| **Email** | If OAuth / profile; parent or guardian email for students aged 12–17 when required | As needed for auth and guardian contact | Sign-in, guardian link | Optional (phone auth available) |
| **Date of birth** | Yes for online-lesson eligibility (including students 12–17) | No (internal) | Age verification | Required for online lessons |
| **Phone number (guardian)** | When required for students 12–17 | Guardian link and booking contact | Guardian contact | Context-dependent |
| **User IDs** | Yes (account ID) | Push infrastructure (Expo, then Google or Apple), only with a push notification | Account, notifications | Required |
| **Address** | Yes | With provider for service | Booking fulfillment | Required for booking |
| **Precise location (lat/long)** | Yes — whenever a service address is saved (GPS **or** manual pin on the map) | No (third parties) | App functionality: save service address, map pin, booking fulfillment | **Required** to save a service address (valid coordinates on submit) |
| **Photos** | Yes (user uploads) | Stored on Famy; admins/providers per policy | Profile, payment proof, provider ID docs | Optional except where required |
| **Other documents** | Yes (providers / payment PDFs) | Reviewed per policy | Verification, payment proof | Context-dependent |
| **Calendar / booking info** | Yes | Between customer and provider | Service scheduling | Required for bookings |
| **Messages** | Yes | Between booking parties | Chat | Optional |
| **Purchase history** | Yes (booking payments) | Payment processors (e.g. Paymob) | Payments, support | Required for paid bookings |
| **App interactions** | Yes | Google (Firebase Analytics) | Product analytics (funnel events, no ads) | Required for usage |
| **Device or other IDs** | Push token | Push infrastructure (Expo, then Google or Apple), with the account ID | Notifications | Optional (push opt-in) |
| **Crash logs / diagnostics** | Yes (when `EXPO_PUBLIC_SENTRY_DSN` is set in the build) | With Sentry (processor) | Stability, error diagnosis | Required for production diagnostics |
| **Health info** | Yes (optional family-member notes such as allergies or medical notes for childcare bookings) | With matched provider for active booking only | Booking safety / care context | Optional |
| **Payment card numbers** | **No in app** | Entered on Paymob hosted flow when paying online | Online payment | User choice |

### Service address coordinates

- Saving a service address stores **latitude and longitude** for the pinned location, not only a text label.
- Coordinates come from **“use my location”** *or* from **manually moving the pin** on the map (`LocationPicker` → `AddressEditor`); denying GPS does **not** avoid coordinate collection if the user still saves an address.
- **Not collected in the background** — only while the user is actively placing or editing an address (foreground map flow).
- Used for **app functionality** (matching, routing context, booking fulfillment with the saved address).
- **Not shared with third parties** for advertising; address details needed for an active booking are shared with the matched provider as part of fulfillment, not sold.

### Firebase Analytics (Google Analytics for Firebase)

- **Collected:** App interaction events (e.g. booking started, payment completed) via `@react-native-firebase/analytics`.
- **Purpose:** Analytics only — product funnel measurement; **not** used for ads or profiling for advertising.
- **Shared:** With Google as processor under the Firebase terms; **not sold**.
- **Advertising ID:** Disabled in `mobile/firebase.json`; the Android `AD_ID`, `ACCESS_ADSERVICES_AD_ID` and `ACCESS_ADSERVICES_ATTRIBUTION` permissions are blocked in `app.config.js`.
- **User-identifying params:** Event payloads must not include names, phone numbers, or account identifiers (current implementation follows this).
- **Play form:** Declare **App activity → App interactions** as collected, shared with Google for analytics, not used for advertising.

### Family / children and target audience

- Target audience in Play Console: **adults, 18 and over** (parents and guardians). Do **not** opt in to the Families program and do not select a child age group; the app is not directed at children.
- Even so, the app stores **children's data entered by a parent** (name, date of birth or age, allergy and medical notes). Declare it under Personal info, Health info and App activity as described above, and make sure the privacy policy says it plainly.
- Not collected: contacts, advertising ID, background location, SMS or call logs. Camera is used for live lessons and for photographing ID documents (provider onboarding).
- Social sign-in: only Google is on by default; Apple, Facebook and email are behind flags (`docs/launch/activation.md`). If any is enabled before release, add Email and user-account data for it.

- Customers may enter **family member name, date of birth/age, relationship**, and optional health/access notes for childcare/tutoring bookings.  
- Declared in privacy policy; not used for third-party advertising in the reviewed app.

### Provider verification

- Government **ID images** and related documents uploaded during provider onboarding; visible to authorized Famy staff per product rules (not copied here).

## Third-party processors (not sold)

- **Supabase** — auth (phone), database, storage, realtime  
- **Firebase Auth** — phone sign-in / OTP delivery (phone number to Google)  
- **Paymob** — card wallet checkout (hosted flow)  
- **LiveKit** — live audio/video for online lessons (ephemeral; not recorded)  
- **Sentry** — crash and performance diagnostics (scrubbed before send)  
- **Expo** — push notification delivery (device push token, the notification text and the account ID it is for; Expo passes the notification to Google or Apple)
- **Google Maps** — map display and geocoding for service addresses  

## Security practices (typical answers)

- Data encrypted in transit: **Yes**  
- Users can request deletion: **Yes** (in-app + web URL)  
- Data handled per privacy policy: **Yes** (link in listing)

## Permissions alignment

See [permissions.md](./permissions.md). No background location.

Camera and microphone are used only during live online lessons (LiveKit). Audio and video are streamed live between the student and the teacher and are **not recorded or stored** by Famy. In the Play form, select **Audio → Voice or sound recordings** and **Photos and videos → Videos** as **collected**, then mark both as **processed ephemerally**, required (not optional), purpose **App functionality**, not shared. Google requires ephemeral off-device processing to be declared in the form; it is only hidden from the public Data safety label.
