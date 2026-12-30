# Maestro on an Android emulator

**CI (every PR):** `node qa/checks/check-maestro-flows.mjs` validates the flow files only.

**Emulator runs are manual:** GitHub Actions → `Mobile Maestro (manual emulator)`. They never touch Production.

## ci-local (default): our own throwaway backend

The runner starts `supabase start` with every migration, the deterministic seed from `qa/local-ci`, and the production web build on port 8099. The emulator reaches them at `10.0.2.2`. Phone codes come from the mock OTP provider, which only works on that loopback stack.

1. Build an emulator APK: run `Mobile preview APK` with `backend=ci-local` (this forces all CPU types). It stays in GitHub artifacts only and is never shared on expo.dev.
2. Run `Mobile Maestro` with `apk_run_id` = that run's id, `backend=ci-local`, and `flows=all` or a list of names.
3. The run summary lists pass or fail per flow. The `maestro-results` artifact holds, for each flow:
   - screenshots;
   - a screen recording (the first 3 minutes);
   - logcat;
   - any crash lines;
   - the JUnit report.

Journeys (`mobile/maestro/journeys`):

| Flow | Checks |
|---|---|
| 10-first-run | splash, the 3 onboarding slides, language switch, login |
| 27-oauth-browser-start | Google sign-in, first half: from a clean install, taps the real Google button. The app creates a random nonce, saves it with the pending sign-in and opens the browser with `redirectTo=famy://auth/callback?oauth_nonce=<nonce>`; the local stack has no Google provider, so Back closes the page. Only the ci-local APK prints the nonce to logcat (`EXPO_PUBLIC_FAMY_CI_LOCAL_OAUTH_NONCE_LOG`; `app.config.js` refuses it in any other build and CI checks the production bundle has no trace of it), and the runner reads it from this flow's logcat |
| 27-oauth-callback-session | Google sign-in, second half, right after 27-oauth-browser-start: opens `famy://auth/callback?oauth_nonce=<that nonce>#access_token=…&refresh_token=…` with a real session the runner mints for the seeded customer (`qa/local-ci/emulator-oauth-session.mjs`), and lands on the customer home. The tokens are masked in the log and the uploaded results. A real Google account login still needs a person on a real device |
| 28-oauth-callback-no-pending | Login CSRF guard: with no sign-in started in the app, a bare callback link signs nobody in. Signed in as the customer, a link with the tutor's session shows the neutral error and the customer stays signed in (also after a cold start); after a clean install, a link with the customer's session shows the error and the app stays on login; with a Google sign-in pending, links with a wrong nonce or no nonce show the error and the app stays on login |
| 11-sign-in-leading-zero | customer signs in typing `010…` with the leading 0 |
| 12/13-sign-up | new customer, phone with leading 0, code read from the local server log |
| 14-four-doors | Quran, music, languages, babysitting open with their own titles and list the seeded provider |
| 15-booking-back-button | phone back button inside a booking with the seeded محفظة stays in the booking |
| 16-cancel-shows-fee | cancel sheet shows the fee (backs out, cancels nothing) |
| 17-payment-screen | unpaid online lesson: payment section and InstaPay instructions |
| 18-online-room | paid online lesson starting now: pre-join camera and microphone screen |
| 19-notification-settings | real push state |
| 20-provider-screens | provider home, bookings, «تقييماتي» lists the seeded review, the seeded payout method |
| 22-babysitting-two-children | two children with the sitter: extra-child price line and the questions (stops before confirming) |
| 25-review-pay-promo | review and pay screen, then the promo codes sheet (stops before confirming; never pays) |
| 21-help-report-problem | help and report a problem |
| 30-language-signed-in | profile: switch to English, the app reloads, the same person is still signed in, texts and tab order are right; then the same back to Arabic. 2 reloads, or the runner fails the flow (5 when it had to sign in first) |
| 31-language-signed-out | the same on the login screen after a clean install, with a restart in English: the place of the language button shows the direction React Native really has. 5 reloads, or the runner fails the flow: the first open, 2 in onboarding, 2 here |
| 32-language-arabic-phone | 31 on a phone set to Arabic, where English once stayed right to left. The runner sets Arabic for the app alone with `adb shell cmd locale set-app-locales`, the value React Native reads, and fails the flow when Android did not keep it. 4 reloads, or it fails too: the first open needs none, and 5 mean that the app did not get the language |
| 29-push-register, 29-push-killed, 29-push-background, 29-push-open, 29-push-receipts | one real push through Expo and Firebase per app state. Not part of `all`: run them with `flows=push`. A clean install says yes to notifications and registers a real Expo token (an emulator may do that only in the ci-local APK, `EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR`, guarded like the nonce flag above); the seeded provider writes a chat message, the local push worker sends it, and the tapped notification must open that conversation. The last step waits for Expo's receipts. Needs the FCM key in EAS: `docs/launch/push-proof.md` |
| 26-provider-apply | new provider applicant: apply step 1 (name, birth date, governorate, photo), step 2 (work mode, zones, services), step 3 (ID tiles with camera first, the one «what is missing» box, grey submit). Stops before submitting; the after-submit screen needs a seeded submitted applicant |

The emulator data comes from `qa/local-ci/seed.mjs` plus `qa/local-ci/emulator-seed.mjs` (a محفظة, a music teacher and a sitter in the Sheikh Zayed area, two young children, a paid online lesson that starts a few minutes after seeding, an unpaid one, a request for the tutor, a review and a payout method). The web CI job applies `emulator-seed.mjs` after its own journeys, so a broken fixture fails the pull request. Every clean install meets the app's notifications question on home, as a person does: the sign-in flows answer «not now» (`_push-prompt.yaml`), so they need an APK built from a commit that has `EXPO_PUBLIC_FAMY_CI_LOCAL_PUSH_ON_EMULATOR`. Every `launchApp` names its permissions, because Maestro grants all of them by default. The remaining `optional` steps only cover screens that vary between app versions.

## iOS simulator

GitHub Actions → `Mobile iOS simulator`: builds the iPhone app on a free Mac runner without an Apple account, checks it, starts it and opens the first screen in Arabic and in English (`ios-first-screen`). The app is built with `FAMY_APK_BACKEND=ci-local-ios`, so it only knows the Mac's own loopback. Results are in the `ios-simulator-results` artifact.

`qa/ios-simulator/run.sh` picks a default iPhone (iPhone 17 when present) and an iPhone SE (3rd generation) for `@small` flows; it creates the small simulator when the device type exists but no device is booted. Results name the device in the fourth column.

Two options, both off by default:

- `start_rounds`: `ios-start-loop`, one clean and one normal start per round, each round with a new Maestro, with the starts and reloads counted;
- `journeys`: `language` (10, 31; no backend) or `booking` (see below). `booking` starts the same local stack as the Android emulator, without Docker, through the experimental native runtime of the Supabase CLI (`qa/ios-simulator/backend.sh`). The web server log path is passed as `WEB_LOG` so `13-sign-up-code` can read mock OTP codes.

With `journeys=booking` or `all`, after `ios-first-screen` the runner executes:

| Flow | Device | What it checks |
|---|---|---|
| 11-sign-in-leading-zero | default | customer sign-in with a leading 0 |
| 12-sign-up-phone, 13-sign-up-code | default | new customer sign-up (OTP from `WEB_LOG`) |
| 14-four-doors | default | the four home doors |
| 16-cancel-shows-fee | default | cancel sheet shows the fee (backs out) |
| 17-payment-screen | default | unpaid online lesson payment block |
| 20-provider-screens | default | provider home, reviews, payout |
| 23-add-child | default | add-child draft and age picker |
| 24-elder-care-booking | default | elder care booking steps (stops before confirm) |
| 26-provider-apply | default | provider apply steps 1–3 (stops before submit) |
| 30-language-signed-in | default | signed-in language switch |
| 25-review-pay-promo | default | review/pay and promo sheet (never pays) |
| ios-1059-screens@small | iPhone SE | #1059: keyboard sheets, «المتابعة بحساب Apple», Latin digits, refused slot, provider dock |
| ios-screens, ios-modal-* | default | Arabic screenshots and menus (never sends) |
| ios-provider-home@large, ios-large-text@large | default | largest Dynamic Type |
| ios-complete-booking | default | full online lesson lifecycle + cancel/refund (see PR for DB-only steps) |

Flows in `mobile/maestro/journeys` not run on iOS:

| Flow | Why |
|---|---|
| 15-booking-back-button | tests Android hardware back; iOS uses the in-app «رجوع» control |
| 18-online-room | LiveKit room is not on the loopback stack |
| 19-notification-settings | not wired in `mobile-ios-simulator.yml` yet |
| 21-help-report-problem | not wired in `mobile-ios-simulator.yml` yet |
| 22-babysitting-two-children | not wired in `mobile-ios-simulator.yml` yet |
| 27-oauth-browser-start, 27-oauth-callback-session, 28-oauth-callback-no-pending | OAuth nonce/logcat paths are Android ci-local |
| 29-push-* | real APNs need an Apple Developer account |
| 31-language-signed-out | covered indirectly via `ios-first-screen` / 10 |
| 32-language-arabic-phone | `adb` locale command is Android-only |

## qa: the hosted Famy QA project (release gate)

The release-gate flows `01`–`06` in `mobile/maestro/flows`. They need:

- a QA-targeted APK;
- `MAESTRO_TEST_PHONE` and `MAESTRO_TEST_OTP`.

`qa/verify-maestro-apk-qa.mjs` refuses any APK that embeds the Production project.
