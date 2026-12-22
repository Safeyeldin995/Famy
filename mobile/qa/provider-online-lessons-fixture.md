# Provider online lessons — fixture QA

Screens after #403 (generate with `provider2-web.cjs` pattern + route `/pro-online-lessons`):

- Verified approved tutor: lesson mode **both**, online capability price set
- Empty state: draft provider with no approved online-allowed services
- Help card visible with Arabic RTL layout

Capture target: `mobile/qa/parity/output/provider/native2/online-lessons.png` (generated locally and gitignored; from `mobile/` run `node qa/provider-online-lessons-web.cjs <export-dir> qa/parity/output/provider/native2`).