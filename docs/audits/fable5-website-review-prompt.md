# Fable 5 — Famy public website design review (short, 1–2 agents max)

You are a senior product designer reviewing the public marketing website of **Famy (فامي)**, an Egyptian app for booking trusted home and online services: babysitting, Quran memorisation (تحفيظ قرآن), music lessons, language lessons and elder care (رعاية كبار السن). The site is Arabic RTL first, with English second. The audience is Egyptian families on their phones.

The product owner says the site looks **old and amateur next to modern sites**, and that two redesign rounds made only small changes. I need your honest expert opinion and a concrete direction that an engineer can build.

## Budget rules
- Use **at most 1–2 sub-agents**, or none. Do not fan out.
- Don't read the whole codebase. Look at the site, then only the files listed below.
- Stop after the deliverable. Don't write code and don't open PRs.

## What to look at
1. **Live site (old design):** https://famyeg.com. Check desktop 1440px and mobile 390px.
2. **New design (not deployed yet):** repo `Safeyeldin995/Famy`, branch `cursor/website-redesign-38cf` (PR #842). Run it locally:
   ```
   git fetch origin cursor/website-redesign-38cf && git checkout FETCH_HEAD
   npm ci   # only if node_modules is missing
   VITE_SUPABASE_URL=https://mjhkaiabfnzewprcnojp.supabase.co \
   VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_D64qG4N5jldifQODMKizXQ_F5_095-H \
   npx vite dev --host 127.0.0.1 --port 5199
   ```
   Take full-page Playwright screenshots at 1440 and 390. Scroll through the page first, because sections fade in on scroll.
3. Files, only if needed: `src/routes/index.tsx`, `src/components/site/SiteLayout.tsx`, `src/components/site/siteStyles.ts`, and the `site.*` keys in `src/lib/i18n/locales/ar.ts`.

## Constraints the direction must respect
- **No photos**: no stock and no AI images. The owner rejected them.
- **No fake data**: no invented reviews, ratings, user counts or people.
- Brand: the pink Famy wordmark. The Arabic font is currently Almarai. Propose a change if you think it matters, with the Google Fonts name.
- Arabic copy must be clear Modern Standard Arabic, with no tashkeel and no trailing periods.
- Must be fast on low-end Android phones, with no horizontal scroll at 360px.

## Deliverable (one reply, under about 900 words)
1. **Verdict, 3 lines:** why it still looks dated. Name the real causes: type, color, spacing, composition, imagery, motion, copy.
2. **References:** 3–5 live sites to emulate, each with the one specific thing to borrow from it.
3. **Design direction:** a concrete spec an engineer can follow without guessing.
   - Fonts and type scale in px, for desktop and mobile.
   - Color tokens in hex.
   - Radius, shadows and grid.
   - Section-by-section layout: hero, services, trust, how it works, app download, FAQ, final CTA, footer.
   - What visual replaces photos: illustration style, 3D, abstract shapes, real UI, or something else. Be specific.
4. **Arabic copy:** rewrite the hero headline, the sub-line and the 5 service one-liners.
5. **Top 10 changes**, ordered by impact.
6. **Mobile notes**, kept separate.

Be blunt. Prefer specific values over adjectives.
