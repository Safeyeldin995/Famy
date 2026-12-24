# Android push: the key, and the proof that a push reaches a phone

A push takes four steps: the app registers an Expo token on the server, the push worker sends to Expo, Expo sends through Firebase (FCM V1) with a key saved in EAS, and the phone shows it. Expo says "ok" to the worker even when the key is missing; only the receipt, some minutes later, says `InvalidCredentials`.

## Is the key there?

GitHub → **Actions → Mobile preview APK → Run workflow** → **runner** = `check-push-key (builds nothing)`. It takes about a minute, builds nothing, and prints yes or no, the Firebase project names, and whether Expo's enhanced push security is on. Green = ready. A red run with "Could not check" means the `EXPO_TOKEN` secret did not work, not that the key is missing.

## Add the key (once, about 5 minutes)

1. Open https://console.firebase.google.com and choose the Famy project (the one that has the Android app `com.famy.app`).
2. Gear icon → **Project settings** → **Cloud Messaging** tab. **Firebase Cloud Messaging API (V1)** must say **Enabled**. If not: the three dots beside it → **Manage API in Google Cloud Console** → **Enable**.
3. **Service accounts** tab → **Generate new private key** → **Generate key**. A `.json` file is saved on the computer. It is a secret: never send it in a chat, an email or the repository.
4. Open https://expo.dev/accounts/safeyeldin/projects/famy/credentials and sign in.
5. **Android** → `com.famy.app` (if it is not listed: **Add Application Identifier**, `com.famy.app`).
6. Under **Service Credentials** → **FCM V1 service account key** → **Add a service account key** → **Upload new key** → choose the file → **Save**.
7. Delete the file from the computer, then run the check above again.

Expo and Google rename buttons from time to time; the same thing from a terminal, in `mobile/`: `npx eas-cli credentials` → Android → `production` → Google Service Account → Manage your Google Service Account Key for Push Notifications (FCM V1) → Set up a Google Service Account Key for Push Notifications (FCM V1).

If the check says enhanced push security is **on**, the Supabase Edge Function secret `EXPO_ACCESS_TOKEN` must be set too, or Expo refuses every push. No new APK is needed after adding the key.

## Prove it on an emulator (never touches Production)

1. **Mobile preview APK** with `runner=github`, `backend=ci-local`.
2. **Mobile Maestro** with `apk_run_id` = that run, `backend=ci-local`, `flows=push`.

It signs in on a throwaway backend, answers the app's question and Android's, and then sends one real push through Expo and Firebase in each state: app not running, app in the background, app open. Each time the notification is tapped and must open its conversation. `29-push-receipts` then waits for Expo's receipt of all three.

## What only a real phone shows

- the Production worker and its database: after installing the new APK and saying yes, the account has one row in `device_push_tokens`, and a test notification from the admin page **الإشعارات** arrives and its ticket gets `receipt_status = ok`
- phone makers that stop background apps (Xiaomi, Oppo, Huawei)
- iPhone: it needs an Apple account and an APNs key, and is not covered here
