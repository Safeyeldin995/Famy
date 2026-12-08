# Web fonts

Self-hosted copies of the Google Fonts files the site used to load from
fonts.googleapis.com (#725). The `@font-face` rules are at the top of
`src/styles.css`.

| File | Family | Weight | Subset |
|---|---|---|---|
| `almarai-{400,700,800}-arabic.woff2` | Almarai | 400, 700, 800 | Arabic |
| `almarai-{400,700,800}-latin.woff2` | Almarai | 400, 700, 800 | Latin |
| `manrope-latin.woff2`, `manrope-latin-ext.woff2` | Manrope (variable) | 400–800 | Latin, Latin Extended |
| `ibm-plex-sans-arabic-{400,600,700}-arabic.woff2` | IBM Plex Sans Arabic | 400, 600 (headings), 700 (legacy) | Arabic |

Almarai and Manrope are licensed under the SIL Open Font License, Version 1.1
(https://openfontlicense.org): Almarai © Boutros International, Manrope © The
Manrope Project Authors.

IBM Plex Sans Arabic is licensed under the SIL Open Font License, Version 1.1:
© IBM.

To add a weight, download the matching file from Google Fonts (or the
@fontsource package) and add an `@font-face` rule with the same `unicode-range`.