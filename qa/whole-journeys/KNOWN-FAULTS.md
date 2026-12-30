# Whole journeys: known product faults (stay red until fixed)

| Journey                       | Last good step                                   | Fault                                          | Issue        |
| ----------------------------- | ------------------------------------------------ | ---------------------------------------------- | ------------ |
| wj-01 babysitter hourly       | — (expected green when stack healthy)            | Price unit «ج.م / الحصة» on hourly apply       | #1067        |
| wj-02 nurse daily / overnight | Admin approve                                    | Elder gender asked on booking step, not search | #1071        |
| wj-02b nurse visit            | Apply or review total                            | Visit priced per hour, not per visit           | #1070        |
| wj-03 companion               | Same as nurse for elder booking                  | Caregiver gender on booking step               | #1071        |
| wj-04b quran online           | Provider apply or customer search                | No teaching row / cannot find tutor from home  | #1073, #1074 |
| wj-04a quran in-home          | Customer list                                    | Tutor not discoverable without teaching setup  | #1073        |
| wj-05a languages online       | Customer home → online                           | No online mode from signed-in home             | #1074        |
| wj-05b music in-home          | Customer search                                  | Teaching-capability gaps                       | #1073        |
| wj-04b / wj-05a online tutor  | Provider home after approval or after accept       | Home hides eligible tutor or wrong payment state | #1081        |
| wj-06 cancel / reschedule     | Depends on upstream babysitter / languages paths | Same as journeys above                         | —            |

Update this table after each fix merges; re-run the affected journey from step 1.
