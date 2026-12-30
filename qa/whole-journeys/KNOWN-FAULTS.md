# Whole journeys — run results

**CI commit:** `858ec7b3` (run 52853681816). **Passed** = reached provider earnings without a harness break or recorded open issue.

| Journey                 | Last good step                              | Error                                                                       | Picture                            | Issue          | Result                |
| ----------------------- | ------------------------------------------- | --------------------------------------------------------------------------- | ---------------------------------- | -------------- | --------------------- |
| wj-00 apply resume      | partial step 1; new `/pro` visit            | #1103 name empty without «التالي»                                           | `04-fault-1103-name-not-saved.png` | 1103           | failed (expected red) |
| wj-01 babysitter hourly | admin approved (UI)                         | harness: `provider_marketplace_eligibility` via service-role `db` → `42501` | shard-1 artifact                   | harness        | failed                |
| wj-02a–c nurse          | same as wj-01 at post-approval `/pro` check | same RPC auth                                                               | shard-1 artifact                   | harness        | failed                |
| wj-03a–b companion      | same                                        | same RPC auth                                                               | shard-2 artifact                   | harness        | failed                |
| wj-04a–b quran          | apply step 2 + admin path                   | RPC auth + #1073 teaching price deferred                                    | `02-fault-1073-teaching-price.png` | 1073 + harness | failed                |
| wj-05a–b lessons        | same                                        | RPC auth + #1073 on teacher apply                                           | shard-3 artifact                   | 1073 + harness | failed                |
| wj-06a cancel refund    | same as wj-01 at post-approval              | RPC auth                                                                    | shard-3 artifact                   | harness        | failed                |
| wj-06b reschedule       | teacher apply + admin                       | RPC auth + #1073                                                            | shard-3 artifact                   | 1073 + harness | failed                |

**Harness fix (next push):** call `provider_marketplace_eligibility` with `authenticatedClient("admin")`, not service-role `db`. Admin mobile row click already uses `li[data-testid="admin-row"]` at 390px.

Journeys that only record **#1073**, **#1103**, or other open issues should stay red until those issues merge; they must not fail on harness errors.
