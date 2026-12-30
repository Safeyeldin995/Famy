# Whole journeys — run results

Harness fixes on this branch (after `f838634c`): apply entry waits for step 1 or «أكمل الطلب»; provider session from the open page (no invented email); known issues recorded with screenshots and asserted at journey end; `wj-00` resume-from-`/pro` test.

**Pre-push on agent VM:** `npx tsc --noEmit` and `npx eslint qa/whole-journeys/**/*.ts` pass. No Docker here, so the 12 earnings journeys were **not** executed locally. Re-run **Whole journeys (1/3–3/3)** on CI after push and replace the table below from artifacts.

**Last CI with journeys executing:** `f838634c` (harness stopped most specs in the first minutes).

| Journey | Last good step | Error | Picture | Issue | Result |
| --- | --- | --- | --- | --- | --- |
| wj-00 apply resume | — | Not run locally (no stack) | — | — | not run |
| wj-01 babysitter hourly | provider signed-up | Harness: clicked missing «أكمل الطلب» (`wj-helpers` apply) | whole-journeys-screens/wj-01-* | — | failed (harness, pre-fix) |
| wj-02a nurse daily | provider signed-up | Same harness apply stop | wj-02a-* | — | failed (harness, pre-fix) |
| wj-02b nurse visit | provider signed-up | Same | wj-02b-* | — | failed (harness, pre-fix) |
| wj-02c nurse overnight | provider signed-up | Same | wj-02c-* | — | failed (harness, pre-fix) |
| wj-03a companion daily | provider signed-up | Same | wj-03a-* | — | failed (harness, pre-fix) |
| wj-03b companion escort | provider signed-up | Same | wj-03b-* | — | failed (harness, pre-fix) |
| wj-04a quran in-home | provider signed-up | Same | wj-04a-* | — | failed (harness, pre-fix) |
| wj-04b quran online | provider signed-up | Same | wj-04b-* | — | failed (harness, pre-fix) |
| wj-05a languages online | provider signed-up | Same | wj-05a-* | — | failed (harness, pre-fix) |
| wj-05b music in-home | provider signed-up | Same | wj-05b-* | — | failed (harness, pre-fix) |
| wj-06a cancel refund | apply submitted | Harness: `accountFromUserId` email sign-in | wj-06a-* | — | failed (harness, pre-fix) |
| wj-06b reschedule | apply step 2 teacher | Known #1073 teaching row/price check | fault-1073-* | #1073 | failed (product, pre-fix) |

**Passed** means the journey reached provider earnings. Update rows after the next CI run only from real screenshots and logs.