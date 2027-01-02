# Whole journeys (issue #1075)

Complete provider and customer paths on the local CI stack at **390 px**, Arabic UI, production build.

## Simulations (only these)

| Simulation           | Where                                                                                           |
| -------------------- | ----------------------------------------------------------------------------------------------- |
| SMS OTP              | `setKnownOtp` after real phone sign-up (`qa/journeys/fixtures.ts`)                              |
| Paymob card capture  | `simulatePaymobCardCapture` (`qa/journeys/payments-helpers.ts`)                                 |
| Visit / lesson clock | `shiftVisit`, booking `start_at` / `end_at` updates (`wj-helpers.ts`, `f-lesson-lifecycle`)     |
| LiveKit attendance   | `apply_livekit_session_webhook_event` + `resolve_online_session_bookings` for online completion |

## CI

- Job `whole-journeys` in `.github/workflows/ci.yml` (matrix **1/3–3/3**, target under 20 minutes per shard).
- Prep once per job: `node qa/local-ci/whole-journey-prep.mjs` (zone ↔ service links only).
- Screenshots: `qa/report/whole-journeys-screens/<journey>/`.
- After admin approval and after each first booking, every journey opens provider `/pro` and checks marketplace visibility and booking payment truth (#1081).
- Navigation is UI-first (home → category → profile → book; admin `/admin` → طلبات الانضمام). Provider, customer and admin sessions stay open in parallel.
- Before push: `npx tsc --noEmit` and `npx playwright test -c playwright.whole-journeys.config.ts --list` (with local stack / seed, as in CI).

## Seed vs live

See `catalog-vs-live.md`. Journey tests do not insert catalog rows mid-flow; they use UI sign-up and admin approval only.

## Run locally

```bash
npm run test:e2e:whole-journeys
# or one file:
npm run test:e2e:whole-journeys -- qa/whole-journeys/wj-01-babysitter-hourly.spec.ts
```
