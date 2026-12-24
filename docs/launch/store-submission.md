# Store submission checklist | قائمة تقديم المتاجر

Status as of 2026-12-24. Ready = done in the repo. Blocked = needs the Product Owner (PO).

## Ready in the repo

- Listings (AR + EN), character counts verified: `mobile/store/listing.ar.md`, `listing.en.md` (Play title 27/28, short 67/66, App Store subtitle 19/28, keywords 79/95, promo 114/117).
- Data safety and Apple privacy drafts match the code (Firebase Analytics with no ad ID, Sentry with scrubbing, foreground location, LiveKit camera/mic not recorded, push token, children's info entered by parents). No contacts access.
- App config: `com.famy.app` on iOS and Android, version 1.0.0 (build numbers remote via EAS), adaptive icon (foreground, background, monochrome) present, camera/mic/location/photo strings in English and Arabic (`mobile/locales/`), unused storage and overlay permissions blocked.
- Privacy policy `https://famyeg.com/privacy`, terms `https://famyeg.com/terms`, data deletion `/data-deletion`, help `/help`, account deletion `/account/delete` are real routes. Use these in the stores: they are the pages the app opens (`mobile/src/lib/legalLinks.ts`) and they carry the full Arabic and English text (`src/lib/site/legalContent.ts`). The older `/content/privacy` opens `/privacy`; the older `/content/terms` still shows a separate text saved in the admin.
- Review notes text: `mobile/store/app-review-notes.md`.

## Blocked on the PO

1. Apple Developer ($99) and Google Play ($25) accounts, with identity verification. **Open question: a personal or an organization Play account?** The facts are in `docs/launch/go-live-checklist.md`, section 7.
2. Google service account JSON (Play API access) saved at `mobile/credentials/`, then replace `REPLACE_WITH_GOOGLE_SERVICE_ACCOUNT.json` in `eas.json`.
3. App Store Connect and every other iPhone step: `docs/launch/ios-steps.md`.
4. Firebase production files: the full text of each in the GitHub repository secrets `GOOGLE_SERVICES_JSON` (Android) and `GOOGLE_SERVICES_PLIST` (iPhone); FCM key / APNs key uploaded in Firebase and Expo credentials (Android steps and check: `docs/launch/push-proof.md`).
5. GitHub repository secrets: `EXPO_TOKEN`, `GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY`.
6. Paymob live credentials and wallet integration ids, Apple Pay merchant id (optional).
7. Sign in with Apple credentials: required by Apple before iOS submission because Google sign-in is on. iPhone builds already switch the button on. Facebook (Meta app and review) stays off for launch; email and password is on in the app; see `docs/launch/activation.md`.
8. Real screenshots (AR + EN), Play feature graphic, demo accounts for reviewers (entered in the consoles only), support email and company legal name.
9. Declare in the consoles: the Play forms in `docs/launch/go-live-checklist.md`, section 7 (**open question there: target age 18+ only, or students from 12 too**), Data safety from `mobile/store/play-data-safety.md`, Apple App Privacy from `mobile/store/apple-privacy.md`. Family data includes children's names, ages and optional health notes: confirm the privacy policy text says this.

## Submit steps

1. Android: GitHub → **Actions → Mobile preview APK → Run workflow** → **profile** = `production`, the rest as it is (one build, after Codex audit). It stops at once if the Maps key or `google-services.json` is missing, checks the built file (it fails if crash reporting is not in it), and saves the Google Play file (`.aab`) under **Artifacts** for **one day**: download it the same day. It submits nothing. iOS: the "Mobile iOS (TestFlight)" workflow, action `build`.
2. Play Console → **Test and release → Testing → Internal testing** → create a release and upload the `.aab`. Once the service account exists, `eas submit --platform android --profile production --path <file.aab>` can do this instead (it uploads to the internal track). Then do sections 3 and 6 of `docs/launch/go-live-checklist.md` with Google's fingerprints.
3. Install the app from the internal test link and run the smoke test (new account with SMS, map, booking, payment, online lesson camera/mic). An `.aab` cannot be installed directly.
4. iOS: the same workflow, action `submit`, then in App Store Connect add listing, screenshots, privacy answers, review notes and demo account, and submit for review.
5. Roll out in stages: `docs/store/staged-rollout.md`.

## Dependency note (2026-12-24)
A release build only takes packages that have been public for at least two weeks, so a bad new version is found by others first. `mobile/package.json` → `expo.install.exclude` therefore holds these at the tested versions, and `expo doctor` does not ask to move them: `expo` 58.1.1, `react-native-screens` 4.30.1, `expo-router` 58.0.34, `expo-linking` 58.0.17, `expo-sharing` 58.0.24, `expo-splash-screen` 58.0.15, `expo-notifications` 58.1.11, `expo-file-system` 58.0.16 and `react-native-worklets` 0.13.0. Move them together with `npx expo install --fix`, and remove the exclude, once the versions it picks are two weeks old (the ones published on 2026-12-22: after 2027-01-05).
