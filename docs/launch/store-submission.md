# Store submission checklist | قائمة تقديم المتاجر

Status as of 2026-12-09. Ready = done in the repo. Blocked = needs the Product Owner (PO).

## Ready in the repo

- Listings (AR + EN), character counts verified: `mobile/store/listing.ar.md`, `listing.en.md` (Play title 27/28, short 67/66, App Store subtitle 19/28, keywords 79/95, promo 114/117).
- Data safety and Apple privacy drafts match the code (Firebase Analytics with no ad ID, Sentry with scrubbing, foreground location, LiveKit camera/mic not recorded, push token, children's info entered by parents). No contacts access.
- App config: `com.famy.app` on iOS and Android, version 1.0.0 (build numbers remote via EAS), adaptive icon (foreground, background, monochrome) present, camera/mic/location/photo strings in English and Arabic (`mobile/locales/`), unused storage and overlay permissions blocked.
- Privacy policy `https://famyeg.com/content/privacy`, terms `https://famyeg.com/content/terms`, help `/help`, account deletion `/account/delete` are real routes (`src/routes/content.$key.tsx`, `account.delete.tsx`, `help.tsx`). There is no `/privacy` or `/terms` route; use the `/content/...` URLs.
- Review notes text: `mobile/store/app-review-notes.md`.

## Blocked on the PO

1. Apple Developer ($99) and Google Play ($25) accounts; Play identity verification and closed-test requirement for new personal accounts.
2. Google service account JSON (Play API access) saved at `mobile/credentials/`, then replace `REPLACE_WITH_GOOGLE_SERVICE_ACCOUNT.json` in `eas.json`.
3. App Store Connect: create the app record, then put the real app id in `ascAppId`, plus API key `.p8`, key id and issuer id in `eas.json` `submit.production.ios`.
4. Firebase production files `GOOGLE_SERVICES_JSON` and `GOOGLE_SERVICES_PLIST` as EAS file secrets; FCM key / APNs key uploaded in Firebase and Expo credentials (Android steps and check: `docs/launch/push-proof.md`).
5. EAS secrets: `GOOGLE_MAPS_ANDROID_API_KEY`, `GOOGLE_MAPS_IOS_API_KEY`, `EXPO_TOKEN`.
6. Paymob live credentials and wallet integration ids, Apple Pay merchant id (optional).
7. Sign in with Apple credentials and flag: required by Apple before iOS submission because Google sign-in is on. Facebook (Meta app and review) and email auth stay off for launch; see `docs/launch/activation.md`.
8. Real screenshots (AR + EN), Play feature graphic, demo accounts for reviewers (entered in the consoles only), support email and company legal name.
9. Declare in the consoles: Play target audience 18+ (not Families), Data safety from `mobile/store/play-data-safety.md`, Apple App Privacy from `mobile/store/apple-privacy.md`. Family data includes children's names, ages and optional health notes: confirm the privacy policy text says this.

## Submit steps

1. From `mobile/`: `eas build --platform android --profile production` and `eas build --platform ios --profile production` (one build each, after Codex audit).
2. Install the build on a device and run the smoke test (login, booking, payment, online lesson camera/mic).
3. `eas submit --platform android --profile production` (goes to the internal track; promote in Play Console).
4. `eas submit --platform ios --profile production`, then in App Store Connect add listing, screenshots, privacy answers, review notes and demo account, and submit for review.
5. Roll out in stages: `docs/store/staged-rollout.md`.

## Dependency note (2026-12-24)
A release build only takes packages that have been public for at least two weeks, so a bad new version is found by others first. `mobile/package.json` → `expo.install.exclude` therefore holds these at the tested versions, and `expo doctor` does not ask to move them: `expo` 58.1.1, `react-native-screens` 4.30.1, `expo-router` 58.0.34, `expo-linking` 58.0.17, `expo-sharing` 58.0.24, `expo-splash-screen` 58.0.15, `expo-notifications` 58.1.11, `expo-file-system` 58.0.16 and `react-native-worklets` 0.13.0. Move them together with `npx expo install --fix`, and remove the exclude, once the versions it picks are two weeks old (the ones published on 2026-12-22: after 2027-01-05).
