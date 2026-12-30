# Whole journeys — run results

Commit `9e1bdce4`: suite did not load (`Duplicate export of 'payBookingCardIfNeeded'`). No journey ran; no screenshots.

| Journey | Last good step | Error | Picture | Issue | Result |
| --- | --- | --- | --- | --- | --- |
| wj-01 babysitter hourly | — | Suite bootstrap: duplicate export `payBookingCardIfNeeded` | — | — | not run |
| wj-02a nurse daily | — | Same bootstrap failure | — | — | not run |
| wj-02b nurse visit | — | Same bootstrap failure | — | — | not run |
| wj-02c nurse overnight | — | Same bootstrap failure | — | — | not run |
| wj-03a companion daily | — | Same bootstrap failure | — | — | not run |
| wj-03b companion escort | — | Same bootstrap failure | — | — | not run |
| wj-04a quran in-home | — | Same bootstrap failure | — | — | not run |
| wj-04b quran online | — | Same bootstrap failure | — | — | not run |
| wj-05a languages online | — | Same bootstrap failure | — | — | not run |
| wj-05b music in-home | — | Same bootstrap failure | — | — | not run |
| wj-06a cancel refund | — | Same bootstrap failure | — | — | not run |
| wj-06b reschedule | — | Same bootstrap failure | — | — | not run |

After this branch push: `npx playwright test -c playwright.whole-journeys.config.ts --list` and `npx tsc --noEmit` pass locally. Full journeys run only on CI/local stack; update this table from CI artifacts when Whole journeys (1/3–3/3) finish.