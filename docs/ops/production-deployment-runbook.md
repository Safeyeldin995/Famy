# Famy Production Deployment Runbook

Companion to `docs/qa/environment.md`. That file governs QA; this one
governs the real Production Supabase project and the Production Vercel
app.

## Production vs QA separation (unchanged from `docs/qa/environment.md`)

| Tier           | Supabase project                                           | App origin                                                   | Env file                       |
| -------------- | ---------------------------------------------------------- | ------------------------------------------------------------ | ------------------------------ |
| Production     | Production ref (masked `mjhk…nojp` elsewhere in this repo) | `https://famyeg.com` (`FAMY_PRODUCTION_APP_ORIGIN`) | `.env` / Vercel Production env |
| QA / local E2E | Famy QA ref `bfwveoqbyqlhixjvdzha`                         | Local `:8099` or QA Preview URL                              | `.env.qa.local` only           |

Every guardrail in `qa/` and `tools/production-reset/` that checks the
Production ref checks it against this same value. Never paste the raw ref
into a chat message, log, or committed file — mask it as `mjhk…nojp`.

## Environment variables

Compiled from actual `process.env.*` / `import.meta.env.*` / `Deno.env.get()`
usage in the codebase — not from `.env.example`, which is not kept
up to date automatically. **Open item:** `.env.example` should be brought
up to date with this list in a follow-up task; until then, this table is
the source of truth.

### Vercel — client-exposed (`VITE_` prefix, bundled into the browser build)

| Variable                                                                       | Purpose                                                                                    |
| ------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------ |
| `VITE_SUPABASE_URL`                                                            | Production Supabase project URL                                                            |
| `VITE_SUPABASE_PUBLISHABLE_KEY` (alias seen in code: `VITE_SUPABASE_ANON_KEY`) | Supabase publishable/anon key                                                              |
| `VITE_VAPID_PUBLIC_KEY`                                                        | Push notification public key; blank keeps push in its documented "not available yet" state |

### Vercel — server-only (no `VITE_` prefix; must never leak to the client bundle)

| Variable                                                                                                 | Purpose                                                                                                                                                                                                 |
| -------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`                                                                                           | Server-side Supabase URL (server code paths)                                                                                                                                                            |
| `SUPABASE_PUBLISHABLE_KEY`                                                                               | Server-side publishable key                                                                                                                                                                             |
| `SUPABASE_SERVICE_ROLE_KEY`                                                                              | Full-privilege key — server-only, never in client code, never logged                                                                                                                                    |
| `AUTH_INTENT_SECRET`                                                                                     | Signs/verifies auth-intent tokens; `requireAuthIntentSecret()` throws if unset — **deploy fails closed, not open, if this is missing**, confirmed by `src/lib/auth/__tests__/authIntent.secret.test.ts` |
| `META_WHATSAPP_ACCESS_TOKEN`                                                                             | WhatsApp Business API access token                                                                                                                                                                      |
| `META_WHATSAPP_PHONE_NUMBER_ID`                                                                          | WhatsApp sending number ID                                                                                                                                                                              |
| `META_WHATSAPP_TEMPLATE_NAME` / `META_WHATSAPP_TEMPLATE_LANGUAGE` / `META_WHATSAPP_TEMPLATE_BUTTON_TYPE` | OTP template configuration                                                                                                                                                                              |
| `FIREBASE_*` (server-side Admin SDK credentials — project ID, client email, private key)                 | Firebase Phone Auth OTP provider (added after this runbook's first draft); required only when `OTP_PROVIDER=firebase`                                                                                   |
| `FAMY_PRODUCTION_APP_ORIGIN`                                                                             | Canonical Production app URL, used by guardrails/tests that must never target Production                                                                                                                |
| `FAMY_ENV`                                                                                               | Tier marker some code paths branch on                                                                                                                                                                   |
| `VERCEL_AUTOMATION_BYPASS_SECRET`                                                                        | Vercel's own automation-bypass mechanism for protected deployments, if in use                                                                                                                           |
| `PAYMOB_SECRET_KEY`                                                                                      | Paymob Egypt Intention API secret key (`Authorization: Token …`) — server-only, never client                                                                                                            |
| `PAYMOB_PUBLIC_KEY`                                                                                      | Paymob public key for Unified Checkout redirect URL — server-only (checkout URL is returned to authenticated clients, not embedded in the bundle)                                                       |
| `PAYMOB_HMAC_SECRET`                                                                                     | Paymob Transaction Processed webhook HMAC secret — server-only                                                                                                                                          |
| `PAYMOB_INTEGRATION_ID`                                                                                  | Paymob card/wallet integration ID passed to Intention API                                                                                                                                               |
| `PAYMOB_NOTIFICATION_URL`                                                                                | Optional override for Paymob webhook URL; defaults to `${SUPABASE_URL}/functions/v1/paymob-webhook`                                                                                                     |

### Supabase Edge Function secrets (set via Supabase dashboard/CLI, separate from Vercel)

Only `send-push-notifications` and `paymob-webhook` exist today:

| Function                  | Secrets / notes                                                                                                                                                                                 |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `send-push-notifications` | See table below                                                                                                                                                                                 |
| `paymob-webhook`          | `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `PAYMOB_HMAC_SECRET` — `verify_jwt = false`; HMAC on `?hmac=` query param is the only auth gate (see `supabase/functions/paymob-webhook/index.ts`) |

`send-push-notifications` secrets:

| Variable                                                 | Purpose                                                                                                                                                                                                                                                                                                                                                                           |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`              | Function's own Supabase client                                                                                                                                                                                                                                                                                                                                                    |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Web push signing                                                                                                                                                                                                                                                                                                                                                                  |
| `NOTIFICATION_WORKER_SECRET` | Optional legacy fallback when Vault lookup is unavailable. Vault `notification_worker_secret` is the single source of truth; the function checks `x-worker-secret` itself (`verify_jwt = false` is intentional). If neither source is configured, it returns 503 `worker_not_configured`. |

### Push worker cron + Vault (after migrations `20261004110000` and `20261004120000` are approved)

The pg_cron job `famy-send-push-notifications` POSTs to
`/functions/v1/send-push-notifications` every minute. It reads **only**
from Supabase Vault at run time — nothing is hard-coded in the migration.
Vault `notification_worker_secret` is the single source of truth for both cron
and the worker. The worker reads it through the service-role-only
`get_notification_worker_secret()` RPC and caches the resolved value for at
most five minutes. `NOTIFICATION_WORKER_SECRET` is only a legacy fallback
when Vault returns no non-empty string or its lookup fails; it does not
override a configured Vault value.

**Product Owner — Supabase Dashboard steps (Production project):**

1. Open **Project Settings → Vault** (or **Database → Vault**, depending on
   dashboard layout) and add two secrets:
   - Name: `notification_worker_secret` — generate a long random string.
   - Name: `project_url` — the Production Supabase project URL (the same
     base URL as `VITE_SUPABASE_URL` / `SUPABASE_URL`, ending with
     `.supabase.co`, no trailing path).
2. On **Edge Functions → send-push-notifications → Secrets**, confirm VAPID secrets are present:
   `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT`.
3. In **Integrations → Cron** (or query `cron.job`), confirm a job named
   `famy-send-push-notifications` exists with schedule `* * * * *` after
   the migration is applied.
4. In Vercel Production, confirm `VITE_VAPID_PUBLIC_KEY` is set so browsers
   can subscribe (already true per Production evidence; re-check after deploy).

Never paste secret values into chat, commits, or logs. If Vault secrets are
missing, the cron invoker logs a NOTICE and skips the HTTP call (no error).

### Open question — who holds the real values

This document lists variable _names_ and _purposes_, not values. Safeyeldin
holds (or can retrieve from Vercel/Supabase dashboards) the actual
Production secrets. **No agent should ever request, paste, or store these
values in chat, commits, or logs.**

## Migration application order

The migration-apply process was genuinely undocumented until 2026-08-27,
when three pending migrations were applied to Production for the first
time under direct observation. What actually happened:

**Confirmed working manual process:** for each migration file, in
timestamp order, its SQL was pasted directly into the Production
project's Supabase Dashboard → SQL Editor and run, after explicitly
confirming the Project Reference ID shown in the dashboard matched the
known Production ref (masked `mjhk…nojp`) — never assumed from a tab
label or memory. This is a real, working, human-confirmed process and
should be treated as the documented one going forward.

**Open finding, not yet explained — flagging rather than guessing:**
before running anything, a pre-check found that 2 of the 3 pending
migrations (`20260824150000_error_logs_monitoring.sql` and
`20260827120000_error_log_client_rate_limits.sql`, both merged as part
of PR #48) were **already present on Production** — table and function
objects for both existed, despite neither ever having gone through the
manual SQL Editor process. A third migration
(`20260826150000_featured_promo_codes.sql`, merged earlier via PR #50)
was confirmed **not** present and required the manual step above. This is
inconsistent with a purely-manual process and suggests something
automatic may be applying some migrations to Production on merge to
`main` — possibly a Supabase GitHub integration (Project Settings →
Integrations), though this has not been confirmed.

**Recommended before this section can be called fully resolved:**
Safeyeldin should check the Production Supabase project's own
**Database → Migrations** history (which timestamps how and when each
migration was actually applied) and **Settings → Integrations** (for a
connected GitHub auto-migration integration). Until that's checked, treat
the two possibilities as both live: (a) an undocumented automatic path
exists and needs to be either formalized or disabled in favor of the
explicit manual process, or (b) someone applied those two by hand outside
any recorded process. Either way, **always verify current state with a
read-only existence check before applying anything** (see the pattern
used successfully on 2026-08-27: query `information_schema.tables` /
`pg_proc` for the objects a migration would create, rather than assuming
"pending" from the migrations folder alone) — this protects against both
failure modes regardless of which one is true.

Migrations remain one-directional (no down-migrations exist in this
repo). Keep every migration additive-only (`CREATE TABLE IF NOT EXISTS`,
`ADD COLUMN IF NOT EXISTS`, `CREATE OR REPLACE FUNCTION`) so a
partially-applied or re-run state fails safely rather than corrupting
data — this pattern held up in practice on 2026-08-27 even with the
already-applied-migrations surprise above.

## Monitoring table privilege reconciliation (2026-09-28)

Production received an approved permission hardening on 2026-09-28 that
is not a 1:1 match for historical repository migration names/versions.
This section records that mapping and the safe follow-up plan. It is
documentation only: do not repair `supabase_migrations` history, do not
rename already-applied remote versions, and do not replay the live
originals.

| Applied on Production (2026-09-28)       | Production version | Repository file                                                                                                                                             |
| ---------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `error_logs_monitoring`                  | `20260928070210`   | `supabase/migrations/20260824150000_error_logs_monitoring.sql`                                                                                              |
| `error_logs_client_privileges_hardening` | `20260928070424`   | no historical repo file; same ACLs are reproduced by `20260928120000_monitoring_table_privilege_hardening.sql`                                              |
| `featured_promo_codes`                   | `20260928070446`   | `supabase/migrations/20260826150000_featured_promo_codes.sql`                                                                                               |
| `error_log_client_rate_limits_hardened`  | `20260928070732`   | existing `20260827120000_error_log_client_rate_limits.sql` plus the table `REVOKE`/`GRANT` now in `20260928120000_monitoring_table_privilege_hardening.sql` |

Live Production table ACLs after that change (RLS and the admin-only
`error_logs_admin_read` SELECT policy were left in place):

- `error_logs`: `REVOKE ALL PRIVILEGES` from `PUBLIC`, `anon`,
  `authenticated`; `GRANT SELECT` to `authenticated`; `GRANT ALL
PRIVILEGES` to `service_role`.
- `error_log_rate_limits`: `REVOKE ALL PRIVILEGES` from `PUBLIC`,
  `anon`, `authenticated`; `GRANT ALL PRIVILEGES` to `service_role`.
- Limiter RPC `error_log_client_rate_limit_allow(text, int, int)`:
  execute revoked from `PUBLIC` / `anon` / `authenticated`, granted to
  `service_role`.

### Safe reconciliation plan (not yet executed)

1. Keep every already-published historical migration file unchanged.
2. Do not `INSERT`/`UPDATE`/`DELETE` Production `supabase_migrations`
   rows to force-name-match the repository.
3. Do not re-run `20260824150000`, `20260826150000`, or
   `20260827120000` on Production. Those objects already exist;
   `CREATE POLICY` without `IF NOT EXISTS` would fail, and replaying is
   out of scope.
4. After merge approval, apply **only** the new forward migration
   `20260928120000_monitoring_table_privilege_hardening.sql` through the
   documented SQL Editor process, after a read-only privilege check and
   an explicit Product Owner yes. The statements are idempotent
   `REVOKE`/`GRANT` matching the already-live ACLs, so a healthy
   Production SQL Editor apply is an ACL no-op only. Pasting this file
   in the SQL Editor does **not** insert a `supabase_migrations` row
   and does **not** create a repository version stamp. ACL application
   and migration-history recording are separate operations.
5. Do not `ALTER DEFAULT PRIVILEGES` schema-wide. Other tables' ACLs
   are out of scope.
6. QA/local databases that already applied the repository timestamps
   (not the Production `20260928*` names) should also apply
   `20260928120000` once. A SQL Editor apply there is likewise ACL-only
   and does not stamp history. A migration runner that records versions
   is independent of Production SQL Editor applies.
7. Repairing or inserting Production `supabase_migrations` rows so the
   repository version `20260928120000` appears in remote history is a
   separately gated operation. It is not implied by applying the
   GRANT/REVOKE SQL and is not authorized by this Issue.

This Issue does not authorize Production/QA migration execution,
history repair, credentials access, or cleanup.

## Rollback plan

**Resolved 2026-08-24 (Safeyeldin confirmed): PITR/backups are enabled on
the Production Supabase project.** A real rollback mechanism does exist.
There are still no down-migrations and no rollback tooling anywhere in
`qa/` or `tools/`, so "rollback" means using Supabase's own PITR restore
(a dashboard/support action, not anything in this codebase), not
reverting via a script here.

**Still open, smaller item:** the exact PITR retention window (how far
back restores can go) hasn't been confirmed yet — needed to state
precisely what "how far can we roll back" means in practice. Until that's
confirmed, treat the safe assumption as "restore is possible, but don't
rely on a specific window without checking the Supabase dashboard's
current backup settings at deploy time."

Two mechanisms exist in total, in order of preference:

1. **Point-in-time recovery (PITR)** — confirmed enabled. This is the
   primary rollback path for a bad Production migration going forward.
2. **A hand-written compensating migration** — for cases where a full PITR
   restore is undesirable (e.g. it would also revert unrelated legitimate
   writes that happened after the bad migration), accept that "rollback"
   means writing and reviewing a _new_ forward migration that undoes the
   damage, not reverting to a prior schema snapshot.

## Monitoring / alerting minimum

Roadmap Milestone 3 requires a minimum of: errors, failed payments, failed
notifications. **Application-side capture shipped 2026-08-30** (PR #48):
`error_logs` table + `admin_monitoring_summary` RPC, client/server error
boundary wiring, `/admin/monitoring` dashboard showing 7-day counts for
errors, failed/rejected payments, and failed/dead notifications, with
Postgres-backed rate limiting on the public error-report endpoint. This
is now live on Production (migration confirmed applied 2026-08-27).

**Still not started:** proactive alerting/paging (e.g. someone gets
notified without having to open `/admin/monitoring`). This was explicitly
scoped out of PR #48 as a separate future product decision, not an
oversight.

## Pre-deploy checklist

1. Confirm `main`'s CI (`Unit, Typecheck, Build`) is green on the exact
   commit being deployed.
2. Before applying any migration, run a read-only existence check
   (`information_schema.tables` / `pg_proc` for the objects it creates)
   against Production first — do not assume "pending" from the migrations
   folder alone (see the Migration application order section above for
   why).
3. Confirm all required env vars (tables above) are set in Vercel
   Production and, separately, as Supabase Edge Function secrets — these
   are two different places and it's easy to update one and forget the
   other.
4. Deploy via Vercel's normal Production deployment path (this repo
   already has Vercel wired to `main` per the CI checks visible on every
   PR).
5. Smoke-test the deployed app against the real Production origin
   (`FAMY_PRODUCTION_APP_ORIGIN`) — manually, not via `npm run test:e2e`,
   which is QA-only per `docs/qa/environment.md` and must never target
   Production.
