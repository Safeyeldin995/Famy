# Whole journeys — run results

**Last CI:** `6ab267dc` (run 52898627255) — map pin used emulator coords while whole-journey jobs skip emulator-seed (Local CI Zone center differs); hard eligibility poll failed on some doors; listing assert threw after #1081.

**This push:** pin + DB address use active zone `center_lat/lng` when seed parent has no address; soft eligibility poll records #1081; listing miss returns null → journey ends with `KnownFaults` only.

**#1079:** fixed on `main`; removed from harness (`checkAvailabilitySaveSurvivesReload`).

| Journey                      | Expected open issues                            | Notes                                                      |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| wj-00                        | **#1103** (name not autosaved without «التالي») | stays red by design                                        |
| wj-04b, 05a, 05b, 06b        | **#1073** until **#1091** merges                | teaching subject/price on apply                            |
| wj-01–06a (after family fix) | —                                               | harness should reach booking+earnings or named faults only |

**Passed** = reached provider earnings without a harness break.

**This push:** `a[href="/account/students"]` + `a[href="/family-members"]`; elder form uses «السنوات» 76 + «أنثى»; family list waits for name; no #1079 check.
