# Apple App Privacy (draft labels)

Use this when completing **App Privacy** in App Store Connect. Canonical store copy lives under `mobile/store/`; update here when mobile collection changes.

## Data linked to the user

| Category | Examples | Purpose | Third parties |
| --- | --- | --- | --- |
| Contact info | Name, phone, email (profile or OAuth), parent or guardian phone and email for students aged 12–17 | Account, bookings, OTP sign-in, guardian contact | Firebase Auth (phone), Supabase |
| Contact info | Date of birth (students 12–17 and online-lesson eligibility) | Age eligibility | Supabase |
| Location | Precise coordinates on saved service addresses | Booking fulfillment | Supabase (not sold) |
| User content | Profile photo, chat, booking notes, payment proof, provider ID docs | App functionality | Supabase storage |
| Financial info | Booking payment history (not card numbers in-app) | Payments | Paymob (hosted checkout) |
| Health & fitness | Optional allergies / medical notes for family members | Childcare booking context | Supabase |
| Audio / video | Live lesson camera and microphone streams | Online lessons | LiveKit (ephemeral, not recorded) |
| Diagnostics | Crash and performance data | App stability | Sentry |
| Identifiers | User id, push token | Account, notifications | Supabase, Expo push |
| Usage Data | Product interaction (Firebase Analytics events such as booking_started) | Product analytics, not ads | Google (Firebase Analytics) |

## Data not linked

- Firebase Analytics events are not used for cross-app advertising. Advertising ID collection is disabled in the reviewed build.

## Tracking

- **No** cross-app tracking for advertising in the reviewed build.

## Account deletion

- In-app deletion for customers and providers; web flow at https://famyeg.com/account/delete

## Sign-in

- Phone number + SMS code (Firebase Auth) when creating an account or resetting a password; phone number + password afterwards.
- Google sign-in is the only social provider on by default. Apple, Facebook and email sign-in exist in code but stay off until their credentials and flags are set (see `docs/launch/activation.md`). Do not list them as live in the listing.
- **Sign in with Apple** must be switched on (and `appleSignInReady` set) before submitting to iOS, because Google sign-in is offered (guideline 4.8). `usesAppleSignIn` is already true in `app.json`.

## Children and age audience

- Parents may enter a child's name, date of birth or age, relationship and optional allergy or medical notes. This is children's data entered by an adult; it is linked to the parent account, shared only with the matched provider for an active booking, and not used for ads.
- Audience: parents and adults 18+. Do not choose "Made for Kids" or the Kids category. Age rating: answer the questionnaire for user-generated content (chat) and real-money payments for real-world services.
- Not collected: contacts, advertising ID, background location, health data from sensors. Camera is also used (photo capture only) for ID document photos.
