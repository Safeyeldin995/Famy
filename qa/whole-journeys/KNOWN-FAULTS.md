# Whole journeys — run results

**Last CI:** `8acd2c6b` — customer signup/family path cleared; **blocked on category listing** (harness: apply step 1 gender + hourly service pick + online student home).

**This push:** apply wizard sets جنس «أنثى»; babysitting picks «جليسة أطفال بالساعة»; elder «نعم/لا» for nursing; `/online/tutors` for signed-in students; address zone/coords assert after setup.

**#1079:** fixed on `main`; removed from harness (`checkAvailabilitySaveSurvivesReload`).

| Journey | Expected open issues | Notes |
| --- | --- | --- |
| wj-00 | **#1103** (name not autosaved without «التالي») | stays red by design |
| wj-04b, 05a, 05b, 06b | **#1073** until **#1091** merges | teaching subject/price on apply |
| wj-01–06a (after family fix) | — | harness should reach booking+earnings or named faults only |

**Passed** = reached provider earnings without a harness break.

**This push:** `a[href="/account/students"]` + `a[href="/family-members"]`; elder form uses «السنوات» 76 + «أنثى»; family list waits for name; no #1079 check.