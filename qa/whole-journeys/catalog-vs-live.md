# Catalog / payment settings: local CI seed vs production

Documented differences for issue #1075 (re-check before merge if migrations change).

| Area                     | Local CI (`qa/local-ci/seed.sql`)                                                                                         | Production expectation                        | Notes                                                                          |
| ------------------------ | ------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------- | ------------------------------------------------------------------------------ |
| Zone ↔ services          | Tutoring service linked in seed zone; **whole-journey-prep** links all active services to all active zones before the job | All launch services enabled per zone in admin | Prep script mirrors admin enabling every launch door                           |
| Seeded users             | Admin, parent, English tutor, bookings                                                                                    | Only admin exists before real sign-ups        | Whole journeys ignore fixture users except **admin** session from global setup |
| Paymob method            | Inserted active as `الدفع بالبطاقة`                                                                                       | Card checkout enabled                         | Never calls real Paymob                                                        |
| School tutoring door     | Can be toggled off in `06-launch-scope`                                                                                   | Launch scope off                              | Whole journeys use launch doors only (`homeCategories.ts`)                     |
| Elder visit service name | Migration may rename to «زيارة تمريض منزلية»                                                                              | Same                                          | Tests use `serviceBySlug('elderly-companionship')`                             |

No commission, VAT, or price **limits** are changed in this pull request.
