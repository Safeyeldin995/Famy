# Apple App Privacy (draft labels)

Use this when completing **App Privacy** in App Store Connect. Canonical store copy lives under `mobile/store/`; update here when mobile collection changes. The same list is in the app itself: `expo.ios.privacyManifests` in `mobile/app.json`. Change both together.

## Data linked to the user

| Category | Examples | Purpose | Third parties |
| --- | --- | --- | --- |
| Contact info (Name, Phone Number, Email Address) | Name, phone, email (profile or OAuth), parent or guardian phone and email for students aged 12–17 | Account, bookings, OTP sign-in, guardian contact | Firebase Auth (phone), Supabase |
| Other data (Other Data Types) | Date of birth (students 12–17 and online-lesson eligibility); gender (family members and providers, and the sign-up choice for the default picture) | Age eligibility, matching care to the person, default picture | Supabase |
| Location (Precise Location) and Contact info (Physical Address) | Address text and precise coordinates of saved service addresses | Booking fulfillment | Supabase (not sold) |
| User content (Photos or Videos, Customer Support, Other User Content) | Profile photo, payment proof, provider ID docs, support requests, chat, booking notes | App functionality | Supabase storage |
| Purchases (Purchase History) | Booking payment history (not card numbers in-app) | Payments | Paymob (hosted checkout) |
| Financial info (Payment Info) | Providers' payout accounts: account holder's name, bank name and account number or IBAN, wallet number, InstaPay address | Paying providers | Supabase |
| Health & fitness (Health) | Optional allergies / medical notes for family members | Childcare booking context | Supabase |
| Diagnostics (Crash Data, Performance Data) | Crash and performance data | App stability | Sentry |
| Identifiers (User ID, Device ID) | User id, push token | Account, notifications | Supabase, Expo push |
| Usage data (Product Interaction) | Product interaction (Firebase Analytics events such as booking_started) | Product analytics, not ads | Google (Firebase Analytics) |

## Not declared: live lesson audio and video

Camera and microphone streams pass through LiveKit during the lesson and are never recorded or stored. Apple counts data as collected only when it is kept longer than needed to answer the request, so Audio Data is not in the list.

## Data not linked

- Firebase Analytics events are not used for cross-app advertising. Advertising ID collection is disabled in the reviewed build.

## Tracking

- **No** cross-app tracking for advertising in the reviewed build.

## Account deletion

- In-app deletion for customers and providers; web flow at https://famyeg.com/account/delete

## Sign-in

- Phone number + SMS code (Firebase Auth) when creating an account or resetting a password; phone number + password afterwards.
- iPhone: Sign in with Apple and Google, always shown together (guideline 4.8). iOS builds turn both on in `mobile/eas.json`. Android: Google only.
- Email and password sign-in is on (`emailAuthEnabled` in `mobile/app.json`).
- Facebook stays off until its credentials and flag are set (see `docs/launch/activation.md`). Do not list it as live in the listing.

## Children and age audience

- Parents may enter a child's name, date of birth or age, relationship and optional allergy or medical notes. This is children's data entered by an adult; it is linked to the parent account, shared only with the matched provider for an active booking, and not used for ads.
- **Not live yet:** the age rule is not in the app. Do not publish or declare the 18+ line below before it is.
- Audience: parents and adults 18+. Do not choose "Made for Kids" or the Kids category. Age rating: answer the questionnaire for user-generated content (chat) and real-money payments for real-world services.
- Not collected: contacts, advertising ID, background location, health data from sensors. Camera is also used (photo capture only) for ID document photos.
