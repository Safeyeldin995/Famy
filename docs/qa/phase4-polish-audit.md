# Phase 4 polish audit

Scope: the v5 screens (#894, #895, #896, #847), checked for consistency only. No redesign.

Method:

- Web: production build against the local Supabase stack (CI order, seeded data). Playwright screenshots at 390px and 1280px of 40 screens across anonymous, customer, provider (`/pro`) and admin roles. Automated sweeps per page for horizontal overflow, computed font sizes, mixed digit systems, tap targets under 40px and failed requests.
- App: static read of `mobile/src/app` and `mobile/src/ui` (no emulator here). Greps for off-token font sizes, raw hex colours, physical left/right styles and hard-coded copy.
- Copy: the shared Arabic locale was grouped by identical short strings and by action wording.

Severity follows `AGENTS.md`. Status: FIXED in this PR, or FOLLOW-UP.

## Findings

| # | Sev | Area | Finding | Status |
|---|-----|------|---------|--------|
| 1 | HIGH | Provider home (`/pro`), 390px | Booking request cards were 400px wide inside a 350px column, so the left edge (amount, earnings, dates) was cut off. Cause: a grid with an implicit `auto` column grew to the card's min-content width. | FIXED (`grid-cols-[minmax(0,1fr)]`) |
| 2 | MEDIUM | Contrast, web | `--muted-foreground` was `#8f838a`: 3.6:1 on white and 3.4:1 on `#f7f5f8`, below 4.5:1 for 12 to 14px secondary text on every screen. The app already uses `#5b4e56` for the same role. | FIXED (`#6e6269`, 5.9:1 on white, 5.4:1 on soft) |
| 3 | MEDIUM | Type scale, `/pro` home | Off-scale sizes `text-[20px]`, `text-[15px]`, `text-[13px]` (the `--text-pro-*` scale is 12/13/14/16/18/22/24/32). | FIXED (`text-pro-22/16/13/18`) |
| 4 | MEDIUM | Tokens, `/pro` home | Raw hex `#F7F5F8` and `#efe9ec` instead of `surface-2` and `border`. | FIXED |
| 5 | MEDIUM | Type scale, admin | 10px and 11px text (online session review buttons, nav badge, taxonomy actions, section chip). Nothing below 12px is allowed. | FIXED (`text-xs`) |
| 6 | MEDIUM | Copy, admin | The retry button read «إعادة المحاولة» in four admin places and «حاول مرة أخرى» everywhere else (10 places). English mixed "Retry" and "Try again". | FIXED (one wording in ar and en) |
| 7 | MEDIUM | Digits | Eastern Arabic digits in the preview hub description (`preview.onboardingDesc`: «٣ خطوات»). Rule: Western digits. | FIXED |
| 8 | LOW | Colour | Brand pink `#F10E72` as small text on white is 4.2:1. The app has `brandText` `#C10B5B` (6.1:1) but the web has no text-only brand token. | FIXED: new `--brand-text` token (`#C10B5B`, 6.1:1; light pink in dark) and Tailwind `text-brand-text`; every `text-brand` / `text-coral` / `text-[var(--site-pink)]` text use and brand-coloured CSS text now uses it. Fills keep `--brand`. |
| 9 | LOW | Tap targets | Marketing header buttons are 36px high (login, menu); footer link «تواصل معنا» is 19px high. Admin shell icon buttons are 36px. | FIXED: header buttons and footer links are `min-h-11` (44px); admin shell, search and password buttons are 44px (sidebar toggle 40px). |
| 10 | LOW | Type scale | Remaining arbitrary sizes in marketing and shared components (`text-[11px]` in lessons chips and home category tile, `text-[0.8rem]` in shadcn form and calendar, `text-[9px]` in availability week tags). | FIXED: all replaced with `text-xs` (12px). |
| 11 | LOW | Tokens | Hard-coded `#0d7a4d` (success text on `/pro` home). No success token reaches 4.5:1 on white (`--success` is 3.3:1). | FIXED: `--success` is now `#0d7a4d` (5.4:1 on white, 4.9:1 on the tint); `/pro` home uses `text-success` instead of the hard-coded colour. |
| 12 | LOW | Copy | Wizard step button is «السابق» while every other back action is «رجوع». Kept: it pairs with «التالي». | FOLLOW-UP (product call) |

## Checked and clean

- Mixed Arabic and Latin digits within one screen: none on any of the 40 web screens at either width (Western digits throughout).
- Horizontal page overflow at 390px: none after fix 1.
- Failed requests or page errors on the captured screens: none.
- RTL: logical properties used across the app (`start/end`); the only physical `left/right` in `mobile/src` are intentional LTR fields (phone, email, payout number, launch animation).
- App fonts and type scale: no raw `fontSize` numbers outside `theme.ts`; all text goes through `Text` with the token scale. Raw hex colours only in the OAuth brand marks (official colours).
- Keyboard and sticky bars (app): forms use `KeyboardFormScreen`; no button found that sits under the keyboard in a static read. Not verifiable on a device here, so the Phase 5 test sheet must cover it.
- Empty states: bookings, favourites, notifications, messages and earnings screens all show a message (screenshots).
