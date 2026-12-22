# Provider screen comparison (Arabic, 390×844)

> الصور القديمة اتشالت من المستودع؛ موجودة في تاريخ git قبل الكوميت ده.
> The old screenshots were removed from the repository; they are in git history before this commit.

Each pair placed the current web preview on the left and the provider route from the Expo web export on the right. These are local synthetic fixtures, not production accounts. The two fixture sets use different sample bookings, dates and balances, so compare layout and flow rather than the literal values. The Expo side is **not an Android emulator capture**; native-device visual parity still needs verification before this draft is considered complete.

| Screen | Web / app pair | Notes |
| --- | --- | --- |
| Dashboard | dashboard | Work summary, requests, upcoming jobs |
| Jobs | jobs | Booking cards and status actions |
| Booking request | booking | Accept and decline |
| Confirmed booking | booking-confirmed | Travel/start progression |
| Completed booking | booking-completed | Final status and back action |
| Schedule | schedule | Weekly hours, vacations, blocked dates |
| Earnings | earnings | Balance buckets and payouts |
| Messages | messages | Conversation list |
| Chat | chat | Thread and composer |
| Profile | profile | Public details and service list |
| Profile edit | profile-edit | Web edits in profile; app uses a separate route |
| Documents | documents | Identity and other document cards |
| Setup overview | setup-home | Progress and outstanding sections |
| Setup: personal | setup-personal | Date and governorate selectors |
| Setup: about | setup-about | Experience and bio |
| Setup: hours | setup-hours | Working hours editor |
| Setup: photo | setup-photo | Photo picker |
| Setup: babysitting | setup-babysitting | Children and ages |
| Setup: references | setup-reference | Reference fields |
| Setup: teaching subjects | setup-subjects | Native grouped subject editor; save RPC exercised in fixture |
| Notifications | notifications | Day grouping and read state |
| Notification preferences | notification-preferences | Native push switches differ from browser capability warning |

Additional app-only evidence: decline, ready to start, in progress, vacation and blocked dates, and schedule saved. The fixture verifies writes for accept, decline, start, completion request, schedule save, and teaching-group save; completed status itself is seeded because customer confirmation is a separate actor.

Recreate the pairs from the worktree root with the web preview fixtures enabled, then from `mobile/` run `npx expo export --platform web --output-dir dist-provider-parity`, `node qa/parity/provider/capture-native.mjs`, `node qa/parity/provider/capture-setup.mjs`, and `node qa/parity/provider/compose.mjs`. `capture-web.mjs` (removed with the `/preview` routes) recorded the matching web-preview routes. Captures and pairs are written to `mobile/qa/parity/output/provider/` (gitignored). All capture scripts intercept network traffic with local fixture data.

Remaining visual differences to resolve before claiming exact parity: profile editing uses a separate screen while web edits inline; fixture data and date differ; native notification preferences expose push controls while the web preview shows a browser-support warning. The app now has the same five provider tabs as web, with Messages reachable from profile and booking/chat links. The 390×844 Expo web rendering also cannot establish Android font metrics, safe-area spacing, or keyboard behavior.
