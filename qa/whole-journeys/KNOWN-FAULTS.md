# Whole journeys — run results

**Last CI:** `0dcce55c` (run 52918019730) — lifecycle step failed: home CTA is «تأكيد الوصول» when `arrived`, not «تفاصيل الحجز» (wj-01–03). wj-06a: wallet refund 0 after card cancel (poll added in `cc7c65f2`).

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
