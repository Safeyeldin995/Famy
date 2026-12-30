# Whole journeys — run results

**CI commit:** `411930e6` (run 52836761421). **Passed** = reached provider earnings.

| Journey | Last good step | Error | Picture | Issue | Result |
| --- | --- | --- | --- | --- |
| wj-00 apply resume | partial step 1 name typed; new `/pro` tab | «أكمل الطلب» click timeout while auto-redirect to apply | `whole-journeys-screenshots-1` | harness | failed |
| wj-01 babysitter hourly | apply «نراجع طلبك»; admin join list open | strict mode: global search placeholder duplicated (hidden desktop) | `whole-journeys-screenshots-1` | harness | failed |
| wj-02a nurse daily | apply step 3 (no nursing docs uploaded) | KnownFaults only #1075 seed fallback hid stop; submit «نراجع طلبك» missing | `whole-journeys-screenshots-1` | 1075 harness | failed |
| wj-02b nurse visit | same as 02a | harness signup/seed masked failure | `whole-journeys-screenshots-1` | 1075 harness | failed |
| wj-02c nurse overnight | same as 02a | harness signup/seed masked failure | `whole-journeys-screenshots-1` | 1075 harness | failed |
| wj-03a companion daily | apply submitted | admin global search strict mode | `whole-journeys-screenshots-2` | harness | failed |
| wj-03b companion escort | apply submitted | admin global search strict mode | `whole-journeys-screenshots-2` | harness | failed |
| wj-04a quran in-home | journey end (profile only) | finishWholeJourney hid body error; #1073 on apply only | `02-fault-1073-teaching-price.png` | 1073 | failed |
| wj-04b quran online | journey end | #1073 recorded; real stop not in thrown error | `whole-journeys-screenshots-2` | 1073 | failed |
| wj-05a languages online | journey end | #1073 on apply | `02-fault-1073-teaching-price.png` | 1073 | failed |
| wj-05b music in-home | journey end | #1073 on apply | `02-fault-1073-teaching-price.png` | 1073 | failed |
| wj-06a cancel refund | apply submitted | admin global search strict mode | `whole-journeys-screenshots-3` | harness | failed |
| wj-06b reschedule | journey end | #1073 on apply | `02-fault-1073-teaching-price.png` | 1073 | failed |

**Next push fixes:** join-list search wait + row «مراجعة الطلب»; nurse step-3 nursing uploads; removed seed fallback; `finishWholeJourney` preserves body errors; wj-00 records **#1103** when name not saved without «التالي».