# Famy: deep UX, UI and stability audit of the app and the admin panel

You are a senior product designer and QA lead. Audit **Famy**, an Egyptian marketplace for family services. Judge it as it will be used in real life by real Egyptian families: many of them are not tech-savvy, have cheap Android phones, slow mobile data and large system fonts, and barely use smartphones.

Your job is to find everything that makes the experience **confusing, ugly, broken, slow or fragile**, and report it precisely so the engineering team can fix it.

---

## 1. Context

- **Repository:** `Safeyeldin995/Famy`. Read `AGENTS.md` first: it is the engineering contract, and it covers the Arabic copy rules.
- **Surfaces in scope:**
  1. The **mobile app** (Expo / React Native) under `mobile/`, customer and provider sides.
  2. The **admin panel** (web) under `src/routes/admin.*`, `src/pages/*` and `src/components/admin/*`.
- **Launch scope:** home has **4 doors**:
  - تحفيظ قرآن: online and at home. Use the words «محفظ» / «حصة تحفيظ» / «تقرير الحفظ», never «درس».
  - موسيقى: at home only.
  - لغات: online and at home, levels مبتدئ / متوسط / متقدم, for kids, adults or both («بتدرس لمين؟»).
  - جليسة أطفال.
- School tutoring is hidden everywhere (it can be switched back on from admin).
- **Language:** Arabic first, in Egyptian dialect, without diacritics and without trailing periods. English is second. The UI is RTL.
- **Phone numbers:** entered as a fixed «+20» prefix plus 10 digits. A leading 0 the user types is removed automatically. Arabic-Indic digits are accepted.
- **Live site:** https://famyeg.com.
- **Previous audit rounds:** R1–R5 already fixed logic, money and security issues. Check open and closed issues labelled `R5-*` so you don't re-report them. **Your focus this time is the look and feel, ease of use, and smoothness of the whole journey**, plus any bug or crash you meet.

## 2. How to work

- **Read the code screen by screen** and, wherever you can, **run it**:
  - Web/admin: `npm ci && npm run dev`. Use the local Supabase stack the CI uses (see `.github/workflows` and `qa/local-ci`) and its seeded test accounts.
  - Take screenshots with Playwright. Chromium is preinstalled; launch it with `executablePath: '/opt/pw-browsers/chromium'` if needed.
  - Check every admin page at **1440px, 1024px and 390px** widths, in Arabic and English.
  - App: read `mobile/src/app/**` and `mobile/src/ui/**`. If you can, render screens with Expo web (`npx expo start --web` in `mobile/`) and take screenshots at 360×740 and 390×844. Also take them at **font scale 1.3**, to simulate large system fonts.
  - Maestro flows are in `qa/` if you can run an emulator.
- **Do not** touch Production data, write SQL to Production, push to `main`, merge anything, or build an APK. Read-only work, plus issues.
- **Never** ask for or print secrets.

## 3. What to check

### A. Look and feel (every screen)

- Text that is **cut off, overflowing, wrapping badly or out of its frame**. Check buttons, chips, tabs, table cells, cards, badges, toasts and modals, with long Arabic names, long English words, and large font scale.
- **Alignment and RTL:**
  - Mirrored icons, back arrows pointing the wrong way, misaligned numbers and prices.
  - Mixed LTR/RTL in one line (phone numbers, amounts like «150 ج.م», dates).
- **Consistency:**
  - One font family per script, one type scale, consistent weights.
  - Consistent spacing grid, corner radius, shadows and button styles.
  - The same colour for the same meaning (success, warning, danger).
- **Numbers:**
  - Western digits everywhere, unless the policy says otherwise.
  - Money is formatted the same way everywhere.
  - Dates and times in Egyptian style.
  - Plurals are correct: «ساعة / ساعتين / 3 ساعات / 11 ساعة».
- **Visual hierarchy:**
  - Is the one main action on each screen obvious?
  - Too many buttons, or too much text?
  - Explanation clutter on admin (the PO wants none).
- **Empty, loading and error states:**
  - Do they exist, look intentional, and tell the user what to do next?
- **Touch targets** are at least 44×44, there is enough contrast, and nothing important sits under the notch or nav bar.

### B. Ease of use for non-tech-savvy users (app)

Walk each journey as a 55-year-old mother on a cheap Android phone:

1. First open: splash, onboarding slides, language, permission prompts (notifications, camera/mic). Is every prompt explained in plain words before it shows?
2. Sign up and log in by phone:
   - the +20 field, with a leading 0 typed;
   - the OTP: auto-read, resend timer, wrong code;
   - forgotten password.
3. Choose a door, then find a provider or tutor. Can she understand prices, trust details, ratings and the online vs at-home choice?
4. Book for herself or for her child. Are the age and child selection, date and time pickers, address and map, and summary clear?
5. Pay: card, InstaPay receipt upload, or cash (at home only). What happens if she leaves halfway, or the network drops?
6. After booking: status updates, reminders, reschedule/cancel (is the fee clear before confirming?), contact, the online lesson room (camera and mic), the lesson report and «تقرير الحفظ», child progress, rating.
7. Notifications: do they open the right screen?
8. Settings, help, account deletion, Terms and Privacy.

For each step, record:

- How many taps it takes.
- Where she would get stuck, and every **dead end**.
- Every place that needs **reading too much**.
- Every **jargon or English word** left in Arabic UI, every formal-Arabic phrase, and every unclear icon without a label.
- What happens with **slow network, no network, app sent to background, phone rotated, back button pressed, double tap**.

Do the same for the **provider side** (محفظ / music teacher / language tutor / babysitter):

- applying, «كمل ملفك», documents;
- choosing subjects, levels and audience;
- availability and prices;
- accepting or declining requests;
- on-the-way and arrived (at home only);
- cancel, and «العميل مش موجود»;
- writing the report;
- the wallet and payout methods.

### C. Admin panel

The owner finds the admin **hard to use, disorganized, and has text out of frame**. Audit every admin page:

- Information architecture:
  - Is the navigation grouped logically?
  - Can the owner find in under 10 seconds:
    - the providers waiting for approval;
    - the payments needing a decision;
    - today's bookings;
    - the «بلغني» leads;
    - the settings for commission, guarantee and cancellation?
- Tables:
  - Column widths and overflowing text; truncation with a tooltip or full view.
  - Sticky headers; sorting and filtering.
  - Pagination; mobile layout (cards instead of tables at 390px).
- Forms:
  - Labels, validation messages, confirmation before destructive or money actions.
  - Success feedback; disabled states while saving; the double-submit guard.
- Provider approval flow end to end:
  - documents viewer, teaching capability review (audience, online/home);
  - request updated details;
  - approve/reject, with clear status after.
- Money pages (payments, refunds, wallets, payouts):
  - Can the owner ever be unsure what to click or what will happen to money? Flag every ambiguity as at least HIGH.
- The notifications page and its test-send flow, with clear per-channel results.
- Consistency with the app's wording and design tokens.

### D. Bugs, crashes and smoothness

- Any runtime error, unhandled promise, undefined access, missing translation key (raw `foo.bar` shown), console error, React key warning, or infinite spinner.
- Performance:
  - janky lists (missing virtualization), heavy images, slow first screen;
  - layout shift;
  - animations that stutter on low-end Android.
- State bugs:
  - stale data after an action, needing manual refresh;
  - wrong screen after the back button;
  - lost form input after rotation or backgrounding.
- Accessibility: screen reader labels on icon buttons, and focus order on admin.

## 4. Output

For **each verified finding**, create a GitHub issue in `Safeyeldin995/Famy` using `gh api` REST (porcelain and GraphQL are blocked):

```
gh api -X POST repos/Safeyeldin995/Famy/issues -f title='[F5-<app-customer|app-provider|admin>][<SEVERITY>] <short title>' -F body=@issue.md
```

Severity:

| Severity | Meaning |
|---|---|
| **BLOCKER** | crash, data loss, money risk, or a user cannot finish a core journey |
| **HIGH** | a typical non-tech user will likely fail or give up, or the admin could make a wrong money decision |
| **MEDIUM** | clearly confusing, ugly or inconsistent, but workable |
| **LOW** | polish |

Issue body:

1. **Where:** the screen or route and `file:line`.
2. **What the user sees:** attach or describe a screenshot (upload images to the issue if you can), at which width or device and in which language.
3. **Why it's a problem** for a real Egyptian family or the owner.
4. **Suggested fix:** concrete. Include the exact Arabic copy you propose, in Egyptian dialect, without diacritics and without trailing periods.
5. End the body with:
   ```
   ---
   _Generated by Fable 5 audit_
   ```

Rules:

- Verify before filing. No duplicates: search existing issues first.
- Group tiny copy fixes for one screen into one issue.

Finally, create one summary issue per area: `[F5-app-customer] summary`, `[F5-app-provider] summary`, and `[F5-admin] summary`. Each lists counts per severity, links to the issues, and your **top 10 changes that would most improve the experience**, ranked.

Also give **one overall recommendation** for the admin redesign: navigation structure, page layout pattern, and table/card pattern. Make it a short spec the team can implement.

Do not fix code yourself unless explicitly asked. The CTO (Claude) will plan and assign the fixes.
