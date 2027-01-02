# Whole journeys — run results

**Reference CI:** `cb9d0da` (run 53301491080). **Passed** = reached provider earnings without a harness break. Shard reds are **KnownFaults** (#1081 on wj-01–03 after full visit; expected until #1081 ships). **Harness fix:** wj-06a `expect.poll().catch` → try/catch (TypeError in cb9d0da).

| Journey | Last good step (655a51ca) | Steps after known fault? | Notes |
| --- | --- | --- | --- |
| wj-00 | apply partial step 1 | n/a | **#1103** only (expected red) |
| wj-01 | visit **completed** | #1081 at awaiting_payment recorded; visit continued | harness: rating looked for home CTA → fixed via «الحجوزات» |
| wj-02a | visit **completed** | #1081 recorded; visit continued | same rating harness fix |
| wj-02b | visit **completed** | #1081 recorded; visit continued | same |
| wj-02c | provider hours / category list | **no** | **#1081** eligibility + listing; no provider card |
| wj-03a | visit **completed** | #1081 recorded; visit continued | rating harness fix |
| wj-03b | visit **completed** | #1081 recorded; visit continued | rating harness fix |
| wj-06a | cancel **confirmed** | #1081 recorded; cancel continued | **#1090** wallet refund 0 vs expected (record, don't throw) |
| wj-06b | tutor list / apply | **no** | **#1073** + **#1074**; `bookingId` null, reschedule not reached |

**Still expected until product PRs:** **#1073**, **#1074**, **#1081** — do not weaken checks.

**This push:** post-visit rating via bottom nav **الحجوزات** → **السجل**; assert home has no `home-active-booking` after completion; **#1090** on wj-06a refund mismatch.