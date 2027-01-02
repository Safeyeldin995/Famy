# Whole journeys — journey table

**Green** = seven standard CI jobs pass; each Playwright journey fails only with **KnownFaults** (open issues below). **Passed** = reached provider earnings.

**Reference run:** `cb9d0da9` (CI 529561…). **This push:** merge `main` (#1078 «أونلاين» on category), remove **#1074** detour, fix wj-06a `expect.poll`.

| Journey | Last step reached (cb9d0da9) | Known faults |
| --- | --- | --- |
| wj-00 apply resume | partial step 1 recorded | **#1103** |
| wj-01 babysitter hourly | **provider earnings** | **#1081** (awaiting-payment copy) |
| wj-02a nurse daily | **provider earnings** | **#1081** |
| wj-02b nurse visit | **provider earnings** | **#1081** |
| wj-02c overnight | category list (no card) | **#1081** (hours eligibility + listing) |
| wj-03a companion daily | **provider earnings** | **#1081** |
| wj-03b companion escort | **provider earnings** | **#1081** |
| wj-04a quran in-home | provider profile snap only | **#1073**, **#1081** |
| wj-04b quran online | lesson flow (online path) | **#1073**, **#1081** |
| wj-05a languages online | tutor list (no booking) | **#1073**, ~~#1074~~, **#1081** |
| wj-05b music in-home | category list (no card) | **#1073**, **#1081** |
| wj-06a cancel refund | cancel confirmed | **harness** `.catch` on poll (fixed); then **#1090**, **#1081** |
| wj-06b reschedule | tutor discovery | **#1073**, ~~#1074~~ |

**Still expected until product PRs:** **#1073**, **#1081**, **#1090**, **#1103**.