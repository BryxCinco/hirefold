# Milestone 0: merge and compress on web

Measured 2026-12-26 in desktop Chromium on a cloud machine, using the five generated sample files (8 pages, 20.47 MB). Times vary by run and will be longer on a phone.

| Limit | Final size | Quality of scans and photos | Time |
|---|---|---|---|
| 5 MB | 4.68 MB | 200 dpi | 2.2 s |
| 2 MB | 1.58 MB | 144 dpi | about 4 s |
| 0.3 MB | 1.06 MB, does not fit, and the app says so | 120 dpi (our minimum) | 5.0 s |

At our minimum quality a scan or photo page took about 160 to 190 KB, so 2 MB holds roughly 10 such pages. Real photos vary with grain and detail.

## Known limits

- Not tested on Safari or a real iPhone. Memory and speed there are the main unknowns.
- HEIC photos are converted only where the browser can open them. Not tested.
- Password-protected and damaged files are refused by name.
- Shrinking a scanned page removes any selectable text behind it.
- Pages with real text are never shrunk, so a designed resume with large pictures can keep a packet over the limit.
- Fillable form fields and digital signatures are not tested. Merging will invalidate a digital signature.
- Sharing depends on the browser. Download always remains.
