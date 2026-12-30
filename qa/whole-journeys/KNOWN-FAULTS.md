# Whole journeys — run results

**CI commit:** `af843b2f` (run 52843709024). **Passed** = reached provider earnings.

| Journey | Last good step | Error | Picture | Issue | Result |
| --- | --- | --- | --- | --- | --- |
| wj-00 apply resume | partial step 1; new `/pro` visit | #1103 name empty without «التالي» (يحفظ طلبك تلقائيا) | `04-fault-1103-name-not-saved.png` | 1103 | failed |
| wj-01 babysitter hourly | apply «نراجع طلبك»; admin search filled | admin-row `.first()` was hidden desktop `<tr>` at 390px | shard-1 artifact | harness | failed |
| wj-02a nurse daily | same as wj-01 at admin | hidden desktop admin-row | shard-1 artifact | harness | failed |
| wj-02b nurse visit | same | hidden desktop admin-row | shard-1 artifact | harness | failed |
| wj-02c nurse overnight | same | hidden desktop admin-row | shard-1 artifact | harness | failed |
| wj-03a companion daily | same | hidden desktop admin-row | shard-2 artifact | harness | failed |
| wj-03b companion escort | same | hidden desktop admin-row | shard-2 artifact | harness | failed |
| wj-04a quran in-home | admin search | hidden admin-row + #1073 on apply in appended faults | `02-fault-1073-teaching-price.png` | 1073 + harness | failed |
| wj-04b quran online | same | hidden admin-row + #1073 | shard-2 artifact | 1073 + harness | failed |
| wj-05a languages online | same | hidden admin-row + #1073 | shard-3 artifact | 1073 + harness | failed |
| wj-05b music in-home | same | hidden admin-row + #1073 | shard-3 artifact | 1073 + harness | failed |
| wj-06a cancel refund | same | hidden desktop admin-row | shard-3 artifact | harness | failed |
| wj-06b reschedule | same | hidden admin-row + #1073 | shard-3 artifact | 1073 + harness | failed |

**Fix on next push:** `filter({ visible: true })` on admin rows (390px uses mobile cards only).