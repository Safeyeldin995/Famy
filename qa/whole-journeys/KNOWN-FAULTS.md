# Whole journeys — run results

**Last CI:** `00ac7d32` (run 52892697878) — signup/address OK; **wj-01** hard-fails on missing `.customer-filter-picker`; **wj-01–06** provider/tutor cards not found after category filters; **wj-05a/04b/06b** online tutor list without `/online/tutors` filter steps.

**This push:** optional service picker (summary card + skip when auto-pick); provider cards via `link`+`hasText` (journey d2); CI parent geolocation for setup map; `/online/tutors` lesson filters before tutor profile (#1074 fallback path).

**#1079:** fixed on `main`; removed from harness (`checkAvailabilitySaveSurvivesReload`).

| Journey                      | Expected open issues                            | Notes                                                      |
| ---------------------------- | ----------------------------------------------- | ---------------------------------------------------------- |
| wj-00                        | **#1103** (name not autosaved without «التالي») | stays red by design                                        |
| wj-04b, 05a, 05b, 06b        | **#1073** until **#1091** merges                | teaching subject/price on apply                            |
| wj-01–06a (after family fix) | —                                               | harness should reach booking+earnings or named faults only |

**Passed** = reached provider earnings without a harness break.

**This push:** `a[href="/account/students"]` + `a[href="/family-members"]`; elder form uses «السنوات» 76 + «أنثى»; family list waits for name; no #1079 check.
