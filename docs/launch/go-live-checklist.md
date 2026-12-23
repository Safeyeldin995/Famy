# Go-live configuration checklist | قائمة إعدادات الإطلاق

Steps for the Product Owner (PO) before the first store build and submission. Each item says where to set the value and how to check it. No real value is written here: every value comes from the PO's own accounts. Never paste keys or files into git or chat.

Related guides: `docs/launch/activation.md` (sign-in and payment providers), `docs/launch/store-submission.md` (store listing and submit steps), `docs/store/eas-accounts-checklist.md`.

---

## 1. `mobile/eas.json` → `submit.production` placeholders

These keys still hold `REPLACE_WITH_*` placeholders. `eas submit` fails until each one is real.

| Key | Placeholder today | Where the value comes from |
|---|---|---|
| `submit.production.android.serviceAccountKeyPath` | `./credentials/REPLACE_WITH_GOOGLE_SERVICE_ACCOUNT.json` | Google Play Console → Setup → API access → a Google Cloud service account with release rights. Download its JSON key. |
| `submit.production.ios.ascAppId` | `REPLACE_WITH_APP_STORE_CONNECT_APP_ID` | App Store Connect → My Apps → Famy → App Information → **Apple ID** (a number). |
| `submit.production.ios.ascApiKeyPath` | `./credentials/REPLACE_WITH_ASC_API_KEY.p8` | App Store Connect → Users and Access → Integrations → App Store Connect API → generate a key, download the `.p8` (only once). |
| `submit.production.ios.ascApiKeyIssuerId` | `REPLACE_WITH_ASC_API_KEY_ISSUER_ID` | Same page: **Issuer ID** above the key list. |
| `submit.production.ios.ascApiKeyId` | `REPLACE_WITH_ASC_API_KEY_ID` | Same page: the key's **Key ID**. |

Steps:

1. Put the JSON and `.p8` files in `mobile/credentials/` on the machine that runs `eas submit` (or upload them as EAS credentials). They must never be committed: check `git status` shows nothing under `mobile/credentials/`.
2. Replace the five values above in `mobile/eas.json` (file names for the two paths, the ids as text).
3. Verify: `grep -n REPLACE_WITH mobile/eas.json` prints nothing, and `eas submit --platform android --profile production` and `--platform ios` both start without a credentials error.

## 2. Store links (`settings.store_links`)

The website badges and the app's "update the app" button read the row `store_links` in the `settings` table (`{"play_url": "", "app_store_url": ""}` until set). While both are empty, the home page shows no store badges, only the line «التطبيق قريبا على Google Play و App Store» (`src/routes/index.tsx`, `<StoreBadges availableOnly />`). Badges marked «قريبا» appear only on the provider share page (`ProviderWebShare`).

1. When each store page is live, copy its public URL:
   - Google Play: `https://play.google.com/store/apps/details?id=com.famy.app`, as Play Console shows it.
   - App Store: the `https://apps.apple.com/...` link from App Store Connect → App Information → **View on App Store**.
2. Set them in the admin: **famyeg.com/admin/settings → «روابط تحميل المتجر»** (Store download links) → Google Play link and App Store link → Save. The form accepts only `https://play.google.com/...` and `https://apps.apple.com/...` links.
3. Verify: the home page `https://famyeg.com/` now shows a badge for each store that has a link (a store with no link has no badge there), in place of the line «التطبيق قريبا على …», and each badge opens the right store page. On a provider share page (`https://famyeg.com/p/<id>`) the same badges no longer say «قريبا».

## 3. App links: `ANDROID_APP_LINK_SHA256` and `APPLE_APP_LINK_TEAM_ID` (#633)

How the files are made: the website server builds them on each request in `src/server.ts` with `src/lib/appLinks/wellKnown.server.ts`. There are no static files in `public/`.

- `/.well-known/assetlinks.json` lists package `com.famy.app` with the fingerprint in `ANDROID_APP_LINK_SHA256`. When the variable is empty, the file is `[]` and Android does not verify the app links.
- `/.well-known/apple-app-site-association` lists `<APPLE_APP_LINK_TEAM_ID>.com.famy.app` for the paths `/booking/*`, `/online/lessons/*`, `/p/*` and `/provider/*`. When the variable is empty, `details` is `[]` and iOS opens those links in the browser.

Steps:

1. Android fingerprint: Google Play Console → Famy → Test and release → Setup → **App signing** (App integrity) → **App signing key certificate** → copy the **SHA-256 certificate fingerprint** (format `AA:BB:...`, 32 pairs). Use the app signing key, not the upload key: Google re-signs the app that users install. The file supports one fingerprint.
2. Apple Team ID: Apple Developer → Membership details → **Team ID** (10 characters).
3. Set both in **Vercel → famy project → Settings → Environment Variables**, environment **Production**: `ANDROID_APP_LINK_SHA256` and `APPLE_APP_LINK_TEAM_ID`. They are server-only: no `VITE_` prefix.
4. Redeploy Production (the server reads them at runtime of the new deployment).
5. Verify:
   - `https://famyeg.com/.well-known/assetlinks.json` shows `com.famy.app` and the same SHA-256 fingerprint (not `[]`).
   - `https://famyeg.com/.well-known/apple-app-site-association` shows `"appID": "<TEAM_ID>.com.famy.app"` (not an empty `details`).
   - Google's checker: `https://digitalassetlinks.googleapis.com/v1/statements:list?source.web.site=https://famyeg.com&relation=delegate_permission/common.handle_all_urls` lists the app.
   - On a phone with the store build installed, a `https://famyeg.com/booking/...` link opens the app directly.

## 4. Sign in with Apple on iOS

Apple guideline 4.8: the iOS app shows Google only when Sign in with Apple is shown too (`showGoogleSignInOnMobile` in `mobile/src/lib/auth/mobileAppleSignIn.ts`). With today's settings the iOS app shows neither.

Where the flags live:

- `mobile/app.json` → `expo.extra.oauthProviders` (today `"google"`) and `expo.extra.appleSignInReady` (today `false`).
- `mobile/app.config.js` lets the build override both: `EXPO_PUBLIC_OAUTH_PROVIDERS` (for example `google,apple`) and `EXPO_PUBLIC_APPLE_SIGNIN_READY=1`.
- The app shows the native Apple button only on iOS, when `"apple"` is in `oauthProviders` **and** `appleSignInReady` is true (`showAppleSignInOnMobile` in `mobile/src/lib/auth/oauth.ts`).

Steps:

1. Finish the Apple side first (see "Sign in with Apple" in `docs/launch/activation.md`): Sign in with Apple capability on `com.famy.app`, a Services ID and a Sign in with Apple key, then **Supabase → Authentication → Sign In / Providers → Apple** enabled with those values. Add the bundle ID `com.famy.app` to that provider's client IDs, because the iOS app signs in with Apple's native token.
2. Turn the flags on for the production build: set `EXPO_PUBLIC_OAUTH_PROVIDERS=google,apple` and `EXPO_PUBLIC_APPLE_SIGNIN_READY=1` in the EAS **production** environment (or change the two values in `mobile/app.json` in a reviewed PR).
3. Optional, for account deletion: the four `APPLE_*` server variables in `docs/launch/activation.md` ("Revoke Apple sign-in on account deletion").
4. Verify on an iPhone with the new build: the login screen shows «المتابعة بحساب Apple» and «المتابعة بحساب Google»; signing in with Apple reaches the home screen or profile setup.

## 5. Supabase redirect allowlist: `famy://auth/callback**`

Google sign-in in the app (and Apple sign-in on Android) returns to `famy://auth/callback?oauth_nonce=<random>` (`mobile/src/lib/auth/oauth.ts`). The random `oauth_nonce` ties the answer to the sign-in started on that phone, so a link carrying someone else's session is refused. Supabase compares its Redirect URLs list as a pattern against the whole URL, so the plain `famy://auth/callback` does **not** accept the `?oauth_nonce=…` part: Supabase would then send the user to the website and the app would never sign in. The entry must end in `**`.

1. **Supabase → Production project → Authentication → URL Configuration → Redirect URLs** → Add URL → `famy://auth/callback**` (exactly, with the two stars) → Save.
2. If a plain `famy://auth/callback` entry is already there, it can stay or be removed; it is not enough on its own.
3. Keep the website entries that are already there (`https://famyeg.com/auth/callback` and the reset-password page).
4. Verify on an Android phone with the store or preview build: «المتابعة بحساب Google» → choose a Google account → the app opens again and reaches the home screen (or profile setup for a new account), not the website.

Why the wide `**` is safe: the allowlist only decides where Supabase may send the session, and `famy://auth/callback**` only matches the app's own `famy://` scheme at the callback path, never a website or another domain. It widens nothing beyond what the exact `famy://auth/callback` entry already allowed, and the app accepts a callback only when its `oauth_nonce` matches the sign-in it started.

---

## Final check before submitting

- [ ] `grep -n REPLACE_WITH mobile/eas.json` prints nothing
- [ ] Store links saved in the admin; the home page shows the badges
- [ ] `assetlinks.json` and `apple-app-site-association` show the real fingerprint and Team ID
- [ ] iOS build shows Apple and Google sign-in; Apple sign-in works
- [ ] `famy://auth/callback**` (with the two stars) is in the Supabase redirect URLs; Google sign-up and sign-in on a real Android phone reach the home screen
