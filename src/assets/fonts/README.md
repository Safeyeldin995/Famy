# Web fonts

Self-hosted copies of the Google Fonts files the site used to load from
fonts.googleapis.com (#725). The `@font-face` rules are at the top of
`src/styles.css`.

| File | Family | Weight | Subset |
|---|---|---|---|
| `almarai-{400,700,800}-arabic.woff2` | Almarai | 400, 700, 800 | Arabic |
| `almarai-{400,700,800}-latin.woff2` | Almarai | 400, 700, 800 | Latin |
| `manrope-latin.woff2`, `manrope-latin-ext.woff2` | Manrope (variable) | 400–800 | Latin, Latin Extended |
| `noto-kufi-arabic-{400,700}-arabic.woff2` | Noto Kufi Arabic | 400, 700 | Arabic |

Almarai and Manrope are licensed under the SIL Open Font License, Version 1.1
(https://openfontlicense.org): Almarai © Boutros International, Manrope © The
Manrope Project Authors.

Noto Kufi Arabic is licensed under the SIL Open Font License, Version 1.1:
© The Noto Project Authors.

To add a weight, download the matching file from Google Fonts (or the
@fontsource package) and add an `@font-face` rule with the same `unicode-range`.