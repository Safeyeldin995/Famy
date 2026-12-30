# Whole journeys — run results

**Commit:** `411930e6` (CI run 52836761421). **Passed** = reached provider earnings.

| Journey | Last good step | Error | Picture | Issue | Result |
| --- | --- | --- | --- | --- | --- |
| wj-00 apply resume | partial step 1 filled; new `/pro` visit | click «أكمل الطلب» timeout (auto-redirect?) | shard-1 artifact | — | failed |
| wj-01 babysitter hourly | provider signup + apply submitted | admin search strict mode (duplicate global placeholder) | shard-1 artifact | harness | failed |
| wj-02a nurse daily | seeded tutor continued after apply submit miss | #1075 signup submit: no «نراجع طلبك» (then seed path) | shard-1 artifact | 1075 | failed |
| wj-02b nurse visit | same as 02a | harness signup + seed continuation | shard-1 artifact | 1075 | failed |
| wj-02c nurse overnight | same as 02a | harness signup + seed continuation | shard-1 artifact | 1075 | failed |
| wj-03a companion daily | provider signup + apply | admin search strict mode | shard-2 artifact | harness | failed |
| wj-03b companion escort | provider signup + apply | admin search strict mode | shard-2 artifact | harness | failed |
| wj-04a quran in-home | reached journey end with faults recorded | #1073 teaching subject/price on apply | `02-fault-1073-teaching-price.png` | 1073 | failed |
| wj-04b quran online | reached journey end | #1073 teaching subject/price on apply | shard-2 artifact | 1073 | failed |
| wj-05a languages online | reached journey end | #1073 (and/or online faults) | shard-3 artifact | 1073 | failed |
| wj-05b music in-home | reached journey end | #1073 on apply | shard-3 artifact | 1073 | failed |
| wj-06a cancel refund | provider signup + apply | admin search strict mode | shard-3 artifact | harness | failed |
| wj-06b reschedule | reached journey end | #1073 | shard-3 artifact | 1073 | failed |

**Harness fixes queued:** join-list search only (`ابحث بالاسم أو الهاتف أو المدينة…`); `wj-00` accepts step 1 without button when `/pro` auto-opens apply.