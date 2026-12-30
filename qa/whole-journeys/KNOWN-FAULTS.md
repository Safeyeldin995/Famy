# Whole journeys — run results

**Branch state:** product code matches `main` (no `src/` / `mobile/` diff). Harness only in `qa/whole-journeys/`, Playwright config, CI job, prep script, LiveKit test env.

**After the push that resolves the `main` conflict:** Whole journeys (1/3–3/3) should run. Replace this table from CI logs and `whole-journeys-screenshots-*` artifacts only.

| Journey | Last good step | Error | Picture | Issue | Result |
| --- | --- | --- | --- | --- | --- |
| wj-00 apply resume | — | awaiting CI | — | — | not run |
| wj-01 babysitter hourly | — | awaiting CI | — | — | not run |
| wj-02a nurse daily | — | awaiting CI | — | — | not run |
| wj-02b nurse visit | — | awaiting CI | — | — | not run |
| wj-02c nurse overnight | — | awaiting CI | — | — | not run |
| wj-03a companion daily | — | awaiting CI | — | — | not run |
| wj-03b companion escort | — | awaiting CI | — | — | not run |
| wj-04a quran in-home | — | awaiting CI | — | — | not run |
| wj-04b quran online | — | awaiting CI | — | — | not run |
| wj-05a languages online | — | awaiting CI | — | — | not run |
| wj-05b music in-home | — | awaiting CI | — | — | not run |
| wj-06a cancel refund | — | awaiting CI | — | — | not run |
| wj-06b reschedule | — | awaiting CI | — | — | not run |

**Passed** = journey reached provider earnings. **Failed** = stopped with a named fault or assertion. **Not run** = shard did not execute the spec.