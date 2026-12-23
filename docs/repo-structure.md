# Repository structure

A short map of the Famy repository, and the plan for making it clearer.

## Top-level folders

| Path | What it is |
|---|---|
| `src/` | The website and admin panel (TanStack Start + React). File routes live in `src/routes/` (`routeTree.gen.ts` is generated). `src/lib/` is also shared with the mobile app through the `@shared/*` alias (`mobile/metro.config.js`, `mobile/tsconfig.json`). |
| `mobile/` | The Expo / React Native app for customers and providers. Expo Router screens in `mobile/src/app/`, Maestro flows in `mobile/maestro/`, store copy in `mobile/store/`, local web QA harnesses in `mobile/qa/`. Has its own `package.json` and `package-lock.json`. |
| `supabase/` | Database and backend: `migrations/` (never delete or rename), `functions/` (edge functions), `templates/` (auth emails), `config.toml` (local stack). |
| `qa/` | All web test tooling. `qa/local-ci/` builds the local Supabase stack and seed for CI, `qa/journeys/` holds the launch journeys and the two visual sweeps (admin; customer and provider), `qa/tests/` the Playwright specs for the hosted QA project, `qa/harness/{issue68,issue70,splash}/` the isolated mock browser harnesses (each with its own `playwright.config.ts`, `dev-server.mjs`, `host/` and `tests/`, run by hand), `qa/__tests__/` Vitest tests for the QA tooling, `qa/checks/` the static guards CI runs (`check-*`, `ar-*`, `report-*`), `qa/teardown/`, `qa/containment/`, `qa/baseline-repair/` and `qa/zone-deactivation/` the safe QA data cleanup modules, `qa/scripts/` manual tools nothing calls, and at the `qa/` root the shared QA libraries (env, registry, clients, CLI guard, `cleanup.mjs`, `preflight.mjs`, `run-with-qa-env.mjs`, `entrypoint-audit.mjs`). |
| `docs/` | Documentation. `design/` (screen specs and mockups), `qa/` (QA environment setup, release checklist and QA evidence), `launch/`, `store/`, `ops/` (Production migration, deployment runbook, security advisor, release-gate env), `archive/` (old planning notes and audits, kept for history). |
| `public/` | Static files served from the site root: `robots.txt`, `sitemap.xml`, `sw.js` (push service worker), `og-image.jpg`, `favicon.ico`, and `email/` images that sent emails link to by URL (keep them even when no code references them). |
| `brand/` | Source SVGs for the Famy logo and app icon. |
| `tools/` | Operator tools: `production-reset/` (guarded reset tool, with Vitest tests run by the root suite) and `generate-splash-assets.mjs` (rebuilds splash images from brand artwork). |
| `.github/` | CI (`ci.yml`), APK build, Maestro emulator run, Production migration workflow and its script. |
| `.claude/`, `.cursor/`, `.lovable/` | Agent and Lovable settings. `AGENTS.md` and `CLAUDE.md` at the root are the engineering contract. |

Root files: `package.json` / `package-lock.json` (npm, used by CI and Vercel), `bun.lock` / `bunfig.toml` (used by Lovable, keep), `components.json` (shadcn/ui config for `src/components/ui`), `vite.config.ts`, `vitest.config.ts` (also runs the mobile Vitest project), `vitest.otp-integration.config.ts` (`npm run test:otp-integration`), `playwright.config.ts` (hosted QA), `playwright.local-ci.config.ts`, `playwright.journeys.config.ts` and `playwright.sweep.config.ts` (CI), `eslint.config.js` / `eslint.ci.config.js`, `vercel.json`, `.env.example` / `.env.qa.example`.

## Phase A (done)

Removed only files nothing references (repo search, workflows, package scripts, configs, open issues): old screenshot evidence from merged PRs (`docs/admin-audit/`, `docs/ADMIN_AUDIT.md`, `docs/customer-final-polish/`, `docs/customer-round-2/`, `mobile/qa/ui-polish-evidence/`, `mobile/qa/a11y-rtl-evidence/`, `mobile/qa/booking-crash-member-age/`, `qa/student-parent-link-evidence/`) and three one-off scripts (`scripts/probe-direct-insert.mjs`, `scripts/patch-types-6a.mjs`, `scripts/generate-rls-initplan-migration.ts`). Everything stays in git history.

## Phase B plan (done)

Each step is a separate PR, run through the full CI order. Paths are old → new.

### B1. Group the one-off Playwright harnesses (done)

Done: the three harnesses now live in `qa/harness/issue68/`, `qa/harness/issue70/` and `qa/harness/splash/`. Run one with `npx playwright test -c qa/harness/<name>/playwright.config.ts`. Each config sets `webServer.cwd` to the repo root, so the dev server runs from the same folder as before the move.

| Old | New |
|---|---|
| `playwright.issue68.config.ts` | `qa/harness/issue68/playwright.config.ts` |
| `qa/issue68-dev-server.mjs` | `qa/harness/issue68/dev-server.mjs` |
| `qa/issue68-host/` | `qa/harness/issue68/host/` |
| `qa/tests/issue68/` | `qa/harness/issue68/tests/` |
| `playwright.issue70.config.ts`, `qa/issue70-dev-server.mjs`, `qa/issue70-host/`, `qa/tests/issue70/` | same shape under `qa/harness/issue70/` |
| `playwright.splash.config.ts`, `qa/splash-dev-server.mjs`, `qa/splash-host/`, `qa/tests/splash/` | same shape under `qa/harness/splash/` |

Updates: `testDir` and `webServer.command` in each config; the config and dev-server names pinned in `qa/*-host/identity.mjs`; `hostDir`/`configPath` in each dev server; relative imports in the specs, `mock-supabase.mjs` and `mock-plugin.mjs` files. Side benefit: these specs leave `qa/tests/`, so the hosted `playwright.config.ts` stops picking them up. Open issue #83 names `playwright.issue68.config.ts` and `qa/tests/issue68/*`; add a comment there with the new paths.

### B2. Archive old planning notes in `docs/` (risk: low) (done)

| Old | New |
|---|---|
| `docs/FAMY_ROADMAP.md` | `docs/archive/FAMY_ROADMAP.md` |
| `docs/FAMY_PRODUCT_COMPLETION_MATRIX.md` | `docs/archive/FAMY_PRODUCT_COMPLETION_MATRIX.md` |
| `docs/FAMY_PATCH_1_ADMIN_MATRIX.md` | `docs/archive/FAMY_PATCH_1_ADMIN_MATRIX.md` |
| `docs/FAMY_PATCH_2_MARKETPLACE_MATRIX.md` | `docs/archive/FAMY_PATCH_2_MARKETPLACE_MATRIX.md` |
| `docs/ux/UX_FRICTION_AUDIT_2026-10.md` | `docs/archive/UX_FRICTION_AUDIT_2026-10.md` |
| `docs/PRODUCTION_DEPLOYMENT_RUNBOOK.md` | `docs/ops/production-deployment-runbook.md` |
| `docs/SUPABASE_SECURITY_ADVISOR.md` | `docs/ops/supabase-security-advisor.md` |
| `docs/env/release-quality-gate.md` | `docs/ops/release-quality-gate-env.md` |
| `docs/QA_ENVIRONMENT.md` | `docs/qa/environment.md` |

Updates: the comment in `.env.qa.example` (points to `docs/QA_ENVIRONMENT.md`), links inside the runbook and the matrices. Keep `docs/otp-providers.md` and `docs/ops/db-migrate.md` where they are: open issues #250 and #404 link to them.

### B3. Separate harness code from screenshots (done)

Done: the former parity evidence folder under `mobile/qa/` is gone. `local-map.cjs` moved to `mobile/qa/lib/`; the parity `*.mjs` scripts (with `provider/`), the parity README, the provider README and the `failures/` records moved to `mobile/qa/parity/`; the old comparison, provider and PO-feedback screenshots (126 PNGs plus their generated JSON, about 6 MB) were deleted and stay in git history. Parity scripts now write captures to `mobile/qa/parity/output/`, which is gitignored. The dead `matching-web.cjs` call was dropped from `mobile/qa/phase1-web.cjs`.

### B4. Remove dead web source files (done)

Each file was checked again before deletion: no import, `@/…` alias, `@shared/*` alias, dynamic `import()` or exported name in `src/`, `mobile/`, `qa/`, `supabase/functions/` or `scripts/`.

Deleted:

- `src/components/famio/BookingSuccessIllustration.tsx`, `src/components/famio/ProviderWeekAvailability.tsx`
- `src/components/home/HomeCategoryGrid.tsx`, `HomeFeaturedCarousel.tsx`, `HomeHeroPanel.tsx`, then `CategoryIcon.tsx` and `categoryTint.ts` (their only users were `HomeCategoryGrid.tsx` and each other)
- `src/components/lessons/LessonSubjectIcon.tsx`
- `src/components/provider/OnboardingWizard.tsx` (an unused re-export of `ProviderOnboardingFlow`)
- `src/lib/icons/categoryIcons.tsx`
- `src/components/famio/CustomerFloatingPanel.tsx` and `StepHeader.tsx`, with the dead `vi.mock` of `CustomerFloatingPanel` in `src/routes/__tests__/otp.screen.test.tsx`

Kept:

- `src/components/famio/ProviderPageHero.tsx`: the issue68 harness fixture `ProviderOnboardingFlow.pre68.tsx` imports it. Its `vi.mock` lines in three tests stay with it. Delete it, and those mocks, if the fixture stops using it.
- `src/components/ui/*`: shadcn kit used by Lovable.
- `src/integrations/supabase/*`: managed by Lovable.

Removed later:

- `src/lib/db/admin-operations-queries.ts`: removed after a fresh grep of `src/`, `mobile/` (including the `@shared` alias), `qa/` and `supabase/functions/` found no imports of the file, its alias or any of its exports. The admin notifications page keeps using `useAdminRetryNotification` from `admin-notification-queries.ts`. The `admin_operations_summary()` database function is untouched.

### B5. Group the flat `qa/` root (done)

Done with a scripted move (50 files) plus `node --check` on every `qa/` module. The `qa/` root went from 100 entries to 55.

| Old | New |
|---|---|
| `qa/check-*.mjs`, `qa/ar-*.mjs`, `qa/report-*.mjs` (14) | `qa/checks/` |
| `qa/teardown-*.mjs` (18) | `qa/teardown/` |
| `qa/containment*.mjs` (9) | `qa/containment/` |
| `qa/baseline-repair*.mjs` (4) | `qa/baseline-repair/` |
| `qa/zone-deactivation-*.mjs` (4) | `qa/zone-deactivation/` |
| `qa/phase1-live-verify.mjs` | `qa/scripts/` |

Updates: the guard paths in `.github/workflows/ci.yml`, `mobile-maestro.yml`, `.github/scripts/db-migrate-production.sh` and the PR template; the `qa:check-maestro` script in `package.json`; relative imports between the moved modules and from `qa/*.mjs`, `qa/global-*.ts`, `qa/__tests__/*` and `src/lib/**`; repo-root paths built at runtime (`..` became `../..` in the checks and the teardown contracts, `.auth/recovery.jsonl` and `report/residue.json` now point one folder up); `AGENTS.md` and the docs. `qa/entrypoint-audit.mjs` now keys its registry by path relative to `qa/` (for example `containment/containment.mjs`) and scans the folders listed in `QA_ENTRYPOINT_DIRS`, so the moved CLIs keep their import-guard check.

Left at the `qa/` root on purpose: the shared libraries the moved modules import (`env.mjs`, `registry.mjs`, `admin-client.mjs`, `cli-entrypoint.mjs` and the others), the CLIs `cleanup.mjs`, `preflight.mjs`, `verify-residue.mjs`, `run-with-qa-env.mjs`, the Playwright and Vitest setup files that configs name by path, and the folders `local-ci/`, `journeys/`, `harness/`, `tests/`, `__tests__/`, `ci/`, `lib/`, `maestro/`.

### Kept on purpose

- `bun.lock` and `bunfig.toml`: CI and Vercel use npm (`package-lock.json`), but Lovable uses bun. Keep both unless Lovable is disconnected.
- `public/email/*.png`: emails that were already sent link to these URLs.
- `tools/generate-splash-assets.mjs`: the only way to rebuild splash images. It needs `sharp`, which is not a dependency, so install it one-off when you run it.
- `qa/scripts/phase1-live-verify.mjs`, `qa/scripts/strip-ar-ui-periods.mjs`: manual read-only and fix-up tools that nothing calls. Both now live in `qa/scripts/`.
