# Whole journeys — run results

**Last CI:** `bc7dcb9f` (run 52915621019) — `/booking/{id}` has no bottom nav; harness called «الرئيسية» too early (wj-01–03, 06a). **Fixed:** back to `/bookings` first, then bottom nav.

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
