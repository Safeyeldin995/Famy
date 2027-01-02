# Whole journeys — journey table

**Green** = seven standard CI jobs pass; each Playwright journey fails only with **KnownFaults** (open issues below). **Passed** = reached provider earnings (or the journey’s intended end step when blocked by a product fault).

**Reference run:** `2b69e084` (CI run [53306853201](https://github.com/Safeyeldin995/Famy/actions/runs/53306853201)). Harness: merge `main` / #1078 («أونلاين» on category), **#1074** removed, wj-06a `expect.poll` try/catch, babysitting book aligned with #1100 home-presence (no separate supervision step).

| Journey | Last step reached | Known faults |
| --- | --- | --- |
| wj-00 apply resume | partial step 1 (new visit) | **#1103** |
| wj-01 babysitter hourly | **provider earnings** | **#1081** (awaiting-payment copy) |
| wj-02a nurse daily | **provider earnings** | **#1081** |
| wj-02b nurse visit | **provider earnings** | **#1081** |
| wj-02c overnight | category list (no card) | **#1081** (hours eligibility + listing) |
| wj-03a companion daily | **provider earnings** | **#1081** |
| wj-03b companion escort | **provider earnings** | **#1081** |
| wj-04a quran in-home | category list (no card) | **#1073**, **#1081** |
| wj-04b quran online | tutor list (no booking) | **#1073** |
| wj-05a languages online | tutor list (no booking) | **#1073** |
| wj-05b music in-home | category list (no card) | **#1073**, **#1081** |
| wj-06a cancel refund | cancel confirmed | **#1081**, **#1090** (wallet 0 vs expected) |
| wj-06b reschedule | tutor discovery | **#1073** |

**Still expected until product PRs:** **#1073**, **#1081**, **#1090**, **#1103**. No harness-only failures on this run.