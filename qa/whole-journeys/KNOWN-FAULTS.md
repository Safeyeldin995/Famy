# Whole journeys — run results

**CI commit:** `858ec7b3` (run 52853681816). **Passed** = reached provider earnings without a harness break or recorded open issue.

| Journey                 | Last good step | Error                                     | Picture                            | Issue          | Result                |
| ----------------------- | -------------- | ----------------------------------------- | ---------------------------------- | -------------- | --------------------- |
| wj-00 apply resume      | partial step 1 | #1103 name empty without «التالي»         | `04-fault-1103-name-not-saved.png` | 1103           | failed (expected red) |
| wj-01 babysitter hourly | admin approved | harness: `/pro` missing hours CTA on home | shard-1 artifact                   | harness        | failed                |
| wj-02a–c nurse          | admin approved | same hours locator                        | shard-1 artifact                   | harness        | failed                |
| wj-03a–b companion      | admin approved | same hours locator                        | shard-2 artifact                   | harness        | failed                |
| wj-04a quran in-home    | hours or later | hours locator + #1073                     | `02-fault-1073-teaching-price.png` | 1073 + harness | failed                |
| wj-04b quran online     | customer setup | setup area label + #1073                  | shard-2 artifact                   | 1073 + harness | failed                |
| wj-05a languages online | customer setup | setup area + #1073                        | shard-3 artifact                   | 1073 + harness | failed                |
| wj-05b music in-home    | hours step     | hours locator + #1073                     | shard-3 artifact                   | 1073 + harness | failed                |
| wj-06a cancel refund    | hours step     | hours locator                             | shard-3 artifact                   | harness        | failed                |
| wj-06b reschedule       | customer setup | setup area + #1073                        | shard-3 artifact                   | 1073 + harness | failed                |

**Harness on `5195a7a6`:** hours via حسابي → مواعيد العمل; customer setup uses `customerZoneNameAr()` (الشيخ زايد) and «موقعي».

Journeys that only record **#1073**, **#1103**, or other open issues should stay red until those issues merge; they must not fail on harness errors.
