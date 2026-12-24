# Launch activation guide | دليل تفعيل طرق الدخول والدفع

Short steps for the Product Owner. **Never paste secrets into git** — use Supabase, Vercel, EAS, and Paymob dashboards only.

---

## Google sign-in | تسجيل الدخول بـ Google

| Step | Where |
|------|--------|
| Create OAuth client (Web + iOS + Android) | [Google Cloud Console](https://console.cloud.google.com/) |
| Client ID & secret | **Supabase → Authentication → Providers → Google** |
| Authorized redirect | Supabase callback URL (copy from Supabase Google provider page) |
| Web flag | Vercel → `VITE_OAUTH_PROVIDERS` includes `google` |
| App flag | EAS secret / `app.config` → `extra.oauthProviders` includes `google` |
| Verify | Web `/login` and app login show **Continue with Google**; complete sign-in lands on home or profile setup |

---

## Sign in with Apple | Apple

| Step | Where |
|------|--------|
| Services ID, Sign in with Apple key, bundle ID | [Apple Developer](https://developer.apple.com/account/) |
| Apple provider | **Supabase → Authentication → Providers → Apple** (Services ID, secret key, key ID, team ID) |
| iOS capability | Xcode / EAS: Sign in with Apple enabled on the app ID |
| Web flag | `VITE_OAUTH_PROVIDERS` includes `apple` |
| App flags | `extra.oauthProviders` includes `apple` **and** `extra.appleSignInReady` = true (or `EXPO_PUBLIC_APPLE_SIGNIN_READY=1`) |
| Verify | iOS native Apple button; web/Android Apple redirect; first sign-in saves name when Apple shares it |

### Revoke Apple sign-in on account deletion (App Store 5.1.1(v), issue #509)

When a user who signed in with Apple on iOS deletes their account, the server revokes their Apple token. It needs the Sign in with Apple key on the **website server**. Add these in **Vercel → Project → Settings → Environment Variables** (Production and Preview). Server-only: never add a `VITE_` prefix, never paste them in chat or git.

| Variable | Value |
|---|---|
| `APPLE_TEAM_ID` | Apple Developer Team ID (10 characters, top right of the developer account) |
| `APPLE_KEY_ID` | Key ID of the Sign in with Apple key (Certificates, Identifiers & Profiles → Keys) |
| `APPLE_PRIVATE_KEY` | Full contents of that key's `.p8` file, including the `BEGIN`/`END` lines (newlines may be written as `\n`) |
| `APPLE_CLIENT_ID` | iOS bundle ID: `com.famy.app` |

- Supabase does not need these four: no edge function uses them. The Supabase Apple provider settings above stay as they are.
- Until all four are set, the app still signs in with Apple, but no token is stored, and deleting an account cannot revoke at Apple.
- Tokens are kept in the private table `apple_sign_in_tokens` (server only; users cannot read it).
- Only the native iOS Apple button stores a token. Web and Android Apple sign-in go through Supabase's browser flow and store none; the App Store rule concerns the iOS app.
- If Apple refuses a revoke, the account is still deleted. **Admin → Monitoring** shows an error with the label `apple_token_revoke_failed`, and the token stays in the table so the revoke can be retried.
- Verify: sign in on iOS with Apple, delete the account in the app, then check that Famy is gone from **Settings → Apple ID → Sign in with Apple** on the iPhone.

---

## Facebook | فيسبوك

| Step | Where |
|------|--------|
| Meta app (Facebook Login) | [Meta for Developers](https://developers.facebook.com/) |
| App ID & secret | **Supabase → Authentication → Providers → Facebook** |
| Valid OAuth redirect | Supabase callback URL |
| Permissions | `email`, `public_profile` only (already requested in app code) |
| App review | Request `email` permission for production |
| Flags | Add `facebook` to `VITE_OAUTH_PROVIDERS` and `extra.oauthProviders` |
| Verify | Facebook button works; if Meta returns no email, user still completes **phone OTP** before the account is usable |

---

## Verified phone (every sign-up method) | تأكيد الهاتف

Apple, Google, Facebook, and email sign-up **do not** make the account usable until the user adds an Egyptian mobile on **«أضف رقم هاتفك»** and confirms it with the **SMS code**. Phone + OTP sign-up is already verified.

| Behaviour | Detail |
|-----------|--------|
| After OAuth or email sign-up | App → `/oauth-setup` or web → `/auth/phone`; online lessons → `/online/complete-profile` |
| Quit halfway | Next open returns to the same phone step until OTP succeeds |
| Number on another account | Message **«هذا الرقم مسجل بحساب آخر، سجل الدخول به»** with a sign-in action (no merge) |
| Server enforcement | Bookings, provider application submit, and customer payments are rejected without a verified phone |
| Verify | Sign up with a test OAuth/email account, finish OTP, then book or pay |

---

## Email & password | البريد وكلمة المرور

| Step | Where |
|------|--------|
| SMTP / Resend | **Supabase → Authentication → Email** (Resend API key in Supabase secrets) |
| Templates | Supabase email templates: Arabic + English, RTL for Arabic |
| Redirect URLs | Add `https://famyeg.com/auth/callback` and `https://famyeg.com/auth/reset-password` (and staging hosts) to **Supabase → URL configuration** |
| App links | The links in these emails open the website (`famyeg.com/auth/callback`, `/auth/reset-password`), not the app: the app opens only booking, lesson and provider links (`mobile/appLinkPrefixes.js`). After confirming, the user signs in in the app |
| Web flag | `VITE_EMAIL_AUTH_ENABLED=1` |
| App flag | `extra.emailAuthEnabled=true` or `EXPO_PUBLIC_EMAIL_AUTH_ENABLED=1` |
| Verify | Sign up → confirmation email → sign in → forgot password → reset link → new password |

---

## Auth emails: Resend SMTP and templates | رسائل البريد (Resend)

Supabase's built-in mailer is English, comes from a Supabase address and allows only a few emails per hour. Move to Famy's own domain and templates. **Never paste the Resend API key into git or chat** — enter it only in the Supabase dashboard.

1. **Verify the domain in Resend**
   1. Open [Resend → Domains](https://resend.com/domains) and press **Add Domain**.
   2. Enter `famyeg.com` and choose the region closest to Egypt (EU is fine).
   3. Resend shows DNS records (SPF `TXT`, DKIM `CNAME`/`TXT`, and an MX record for bounces). Add each one exactly as shown in the DNS panel of the registrar that manages `famyeg.com`.
   4. Press **Verify DNS Records** in Resend. Wait until the status is **Verified** (it can take from minutes up to a few hours).
2. **Create an API key**: Resend → **API Keys** → **Create API Key** with the **Sending access** permission for `famyeg.com`. Copy it once.
3. **Set custom SMTP in Supabase**: [Supabase dashboard](https://supabase.com/dashboard) → Famy project → **Authentication → SMTP** (or **Project Settings → Authentication → SMTP Settings**) → turn on **Enable custom SMTP** and enter:

   | Field | Value |
   |-------|-------|
   | Host | `smtp.resend.com` |
   | Port | `465` |
   | Username | `resend` |
   | Password | the Resend API key from step 2 (you enter it here yourself) |
   | Sender email | `no-reply@famyeg.com` |
   | Sender name | `فامي` (shown as «فامي» <no-reply@famyeg.com>) |

   Press **Save**.
4. **Paste the templates**: Supabase → **Authentication → Email Templates**. For each type below, set the **Subject** and paste the whole file as the message body, then **Save**. Each email is bilingual: Arabic first (right to left), then English.

   | Template in Supabase | Subject | File |
   |----------------------|---------|------|
   | Confirm sign up | `أكد بريدك في فامي \| Confirm your email` | `supabase/templates/confirm-signup.html` |
   | Reset password | `إعادة تعيين كلمة المرور في فامي \| Reset your password` | `supabase/templates/reset-password.html` |
   | Magic link | `رابط الدخول إلى فامي \| Your sign-in link` | `supabase/templates/magic-link.html` |
   | Change email address | `أكد بريدك الجديد في فامي \| Confirm your new email` | `supabase/templates/change-email.html` |

   The same files are wired for the local stack in `supabase/config.toml` (`[auth.email.template.*]`).
5. **Raise the email rate limit**: Supabase → **Authentication → Rate Limits** → raise **Rate limit for sending emails** from the default (low) value to a launch value such as `100` per hour, then **Save**. This control is available once custom SMTP is on.
6. **Verify**: sign up with a real inbox on `/online/signup`. The email must arrive from «فامي» <no-reply@famyeg.com>, Arabic first, and the button must land on the app. Repeat for **Forgot password**.

---

## Password rule | قاعدة كلمة المرور

One rule is used everywhere: **at least 8 characters, with at least one English letter (a-z or A-Z) and at least one digit (0-9)**. The code is `src/lib/auth/passwordRule.ts` (web directly, app through `@shared`), and a unit test keeps it identical to `supabase/config.toml` for the local stack. Production does not read that file, so set the same values in the dashboard:

1. Supabase dashboard → Famy project → **Authentication → Sign In / Providers → Email** (on some dashboard versions: **Authentication → Policies**).
2. **Minimum password length**: `8`.
3. **Password requirements**: **Letters and digits** (`letters_digits`; lowercase and uppercase letters are not both required).
4. **Save**.

**Leaked-password protection** (blocking passwords found in known breaches) needs the Supabase **Pro** plan. The Product Owner decided to **postpone it**. The rule above is the protection for now. When the project moves to Pro, turn on **Prevent use of leaked passwords** in the same screen.

---

## Apple Pay & Google Pay (Paymob) | Apple Pay وGoogle Pay

| Step | Where |
|------|--------|
| Paymob wallet integrations | **Paymob dashboard** — Apple Pay & Google Pay integration IDs |
| Apple Pay domain / merchant | Apple Merchant ID; domain verification file on `famyeg.com`; certificate via Paymob |
| Server env | Vercel: `PAYMOB_APPLE_PAY_INTEGRATION_ID`, `PAYMOB_GOOGLE_PAY_INTEGRATION_ID` (and existing Paymob keys) |
| App | `APPLE_PAY_MERCHANT_ID` / EAS env; Paymob native plugin in `app.config.js` |
| App flag | No extra UI flag — `/api/mobile/paymob-capabilities` returns true only when IDs are set |
| Verify | On a booking, wallet methods appear only when capabilities are true; failed wallet → user can pick card, InstaPay, or cash |

---

## Production defaults (today)

- **App, on:** Google (`oauthProviders` in `mobile/app.json`), email and password (`emailAuthEnabled` there), and Apple on iPhone only (`build.*.ios.env` in `mobile/eas.json`).
- **App, off:** Facebook. Apple Pay and Google Pay stay hidden until the Paymob integration IDs are set on the server.
- **Website:** a button shows only when it is switched on in Vercel (`VITE_OAUTH_PROVIDERS`, `VITE_EMAIL_AUTH_ENABLED`); with both empty there are none.
