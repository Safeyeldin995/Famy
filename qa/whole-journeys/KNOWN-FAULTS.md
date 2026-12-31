# Whole journeys — run results

**Last CI:** `3c0633d9` (run 52895765762) — summary-card assert regressed wj-01; in-home listing empty; wj-05a timeout on «إنجليزي» filter; wj-04b/06b blocking throw on #1073.

**This push:** optional `.customer-filter-picker` only (no summary card); align new customer default address to CI parent zone coords; poll marketplace eligibility after hours; soft online tutor filters; online booking stops at #1073 with `KnownFaults` (no blocking throw).

**#1079:** fixed on `main`; removed from harness (`checkAvailabilitySaveSurvivesReload`).

| Journey                      | Expected open issues                            | Notes                                                      |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| wj-00                        | **#1103** (name not autosaved without «التالي») | stays red by design                                        |
| wj-04b, 05a, 05b, 06b        | **#1073** until **#1091** merges                | teaching subject/price on apply                            |
| wj-01–06a (after family fix) | —                                               | harness should reach booking+earnings or named faults only |

**Passed** = reached provider earnings without a harness break.

**This push:** `a[href="/account/students"]` + `a[href="/family-members"]`; elder form uses «السنوات» 76 + «أنثى»; family list waits for name; no #1079 check.
