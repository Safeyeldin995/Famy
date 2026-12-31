# Whole journeys — run results

**Last CI:** `711c5562` (run 52912624255) — accept on provider home OK; **harness** failed `customerGoRoleHome` after booking «رجوع» landed on `/bookings` (wj-01, 02a/b, 03a/b, 06a). **Fixed:** `2a08bc4f` uses bottom nav from `/booking` and `/bookings`.

**Prior:** `6ab267dc` — zone pin / #1081 eligibility soft-record.

**#1079:** fixed on `main`; removed from harness (`checkAvailabilitySaveSurvivesReload`).

| Journey                      | Expected open issues                            | Notes                                                      |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| wj-00                        | **#1103** (name not autosaved without «التالي») | stays red by design                                        |
| wj-04b, 05a, 05b, 06b        | **#1073** until **#1091** merges                | teaching subject/price on apply                            |
| wj-01–03, 06a                | **#1081** (awaiting-payment copy on provider home) may record mid-journey; journey should still finish | |
| wj-04a, wj-05b               | **#1081** listing/eligibility                             | KnownFaults at end                                           |

**Passed** = reached provider earnings without a harness break.

**This push:** `a[href="/account/students"]` + `a[href="/family-members"]`; elder form uses «السنوات» 76 + «أنثى»; family list waits for name; no #1079 check.
