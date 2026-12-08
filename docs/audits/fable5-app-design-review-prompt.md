# Fable 5: Famy mobile app design review (short, 1–2 agents max)

You are a senior product designer. Your job is to review the **Famy (فامي) mobile app** before it goes to Google Play and the App Store.

Famy is an Egyptian app for booking trusted services:
- babysitting
- Quran memorisation
- music lessons
- language lessons
- elder care

The UI is Arabic RTL first, with English second. The users are Egyptian families and providers, often on low-end Android phones.

The public website was just redesigned from your earlier spec and is live at https://famyeg.com. The product owner wants the app to look **as modern as the new website, and preferably better**. The app must also stay excellent to use, because this is where real bookings and payments happen.

## Budget rules
- Use **at most 1–2 sub-agents**, or none.
- Don't read the whole repo; open only the files listed here.
- Don't write code, don't open PRs and don't build APKs. Stop after the deliverable.

## What to look at
1. **The real app as it is now:** emulator screenshots from every customer and provider journey. Repo `Safeyeldin995/Famy`, GitHub Actions run `47759524578`, artifact `maestro-results`. Download it with:
   ```
   gh run download 47759524578 -R Safeyeldin995/Famy -n maestro-results -D app-shots
   ```
   The screenshots are under `app-shots/**/takeScreenshot/*.png` and cover:
   - onboarding and login
   - customer home and the service doors
   - a provider profile
   - the booking steps for babysitting and elder care
   - payment
   - the bookings list and cancel
   - the online room
   - notifications
   - help
   - the provider screens
2. **The website (target visual language):** https://famyeg.com on desktop and mobile.
3. **A first attempt that was not yet approved:** PR #846, branch `cursor/mobile-design-refresh-9a23`. It ports the website tokens into the app (cream, IBM Plex Sans Arabic, per-service colours, onboarding without AI images). Judge whether this direction is enough or too shallow.
4. **Files, only if needed:**
   - `mobile/src/ui/theme.ts` (all design tokens)
   - `mobile/src/app/_layout.tsx` (fonts)
   - `mobile/src/app/onboarding.tsx`
   - the customer home screen under `mobile/src/app/`
   - `mobile/src/ui/ProviderCard.tsx`
   - `mobile/src/ui/CustomerBottomNav.tsx`
   - `mobile/src/ui/Button.tsx`

## Constraints
- **No photos**, stock or AI. **No fake data**: no invented reviews, ratings, counts or people.
- Keep the website's design tokens (below) so the app and the site read as one brand. You may add app-specific tokens.

  | Token | Value |
  |---|---|
  | Cream | `#FFF6EE` |
  | Ink | `#1A0F16` |
  | Text-2 | `#5B4E56` |
  | Line | `#EADFE4` |
  | Pink | `#F10E72` |
  | Pink-tint | `#FFE3EF` |
  | Plum | `#2A0F22` |

  | Service | Colour |
  |---|---|
  | babysitting | `#FFD9A8` |
  | quran | `#BFE8D2` |
  | elder care | `#CFE0FF` |
  | languages | `#E4D4FF` |
  | music | `#FFC9DC` |

  The font is IBM Plex Sans Arabic 400/700, with Manrope for Latin.
- Arabic copy must be clear Modern Standard Arabic, with no tashkeel and no trailing periods.
- Don't change booking logic or the order of steps unless a step is genuinely confusing. If so, say why.
- Native performance: avoid blur, heavy shadows and large images.
- Touch targets are at least 44px.

## Deliverable (one reply, under about 1,000 words)
1. **Verdict:** 3 lines on what makes the app look dated or amateur today, using real causes from the screenshots.
2. **On PR #846:** is porting the tokens enough? What is missing?
3. **References:** 3–5 apps to emulate (for example Airbnb, Careem, Talabat, Headspace, Uber), each with the one specific thing to borrow.
4. **App design spec**, concrete enough for an engineer:
   - the type scale in px for the phone
   - spacing and radius
   - components: button, card, chip, list row, bottom nav, header, bottom sheet, empty state, status chip
   - each one with its states
5. **Screen by screen:** what to change on onboarding, login, home, the service list, the provider profile, the booking steps, payment, the bookings list, the booking detail and the provider home.
6. **Top 10 changes**, ordered by impact.
7. **Arabic copy fixes:** any awkward lines you spot, with a rewrite.

Be blunt. Prefer specific values over adjectives.
