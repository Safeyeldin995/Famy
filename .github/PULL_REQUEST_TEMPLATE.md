## Task / Issue reference

<!-- Link the GitHub Issue or task spec -->

## Scope

<!-- What this PR changes and why -->

## Files changed

<!-- List the main files or areas touched -->

## Acceptance criteria

- [ ] <!-- Criterion 1 -->
- [ ] <!-- Criterion 2 -->

## Verification results

| Check | Result |
|---|---|
| `npm run test:unit` | |
| `npx tsc --noEmit` | |
| `npm run build` | |
| QA module syntax (`node --check` for every `qa/**/*.mjs`) | |
| `npm run test:release-gate:db` | |
| `node qa/checks/check-maestro-flows.mjs` | |
| Release gate admin Playwright (`npm run test:release-gate:admin`) | |

## Crash-free sessions (store builds only)

| Metric | Value |
|---|---|
| Sentry crash-free sessions % (last 7 days) | |
| Meets ≥ 99.5% gate | Yes / No / N/A (not a store build) |

## Database migration

- [ ] Yes
- [ ] No

## Remote QA operation

- [ ] Yes
- [ ] No

## Secrets added or changed

- [ ] Yes
- [ ] No

## Preview verification

<!-- Describe Preview URL checks, or N/A -->

## Auditor findings

<!-- Link or summarize independent audit feedback, or N/A -->

## Production safety

- [ ] I confirm Production was not accessed directly for this change.
