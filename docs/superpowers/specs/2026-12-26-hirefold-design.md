# Hirefold design

Approved 2026-12-26. Web first; native builds are postponed.

## Intent
Filipino job seekers keep their requirements in one place and answer "one PDF, under 2MB, today" from their phone, without files leaving the device unless they share them.

## Hard rules
- No backend, accounts or analytics. Never upload or log document contents.
- If a packet cannot reach the size limit and stay readable, say so. Never silently ruin quality.
- Exclude app files from iCloud and Google device backup (native). Only the user's encrypted backup file moves data.
- Expiry dates are typed by the user, never assumed.
- Tests use generated sample files only.

## Approaches considered for compression
1. **Re-render scanned pages as JPEG, copy text pages untouched (chosen).** pdf.js draws pages on web; a small native module can do it later behind the same interface.
2. Rasterise every page: simpler, but ruins text pages.
3. Recompress images inside the PDF: keeps structure, but needs a decoder for every PDF image format.

## Structure
- `src/pdf/packet.ts` merge and compress rules, no browser code
- `src/pdf/platform.web.ts` pdf.js and canvas; `platform.ts` is the native placeholder
- Later: `src/core` (status, naming, matching), `src/storage` (Dexie on web, SQLite and files on native)

## Data model
Document (type, title, issue date, expiry date) has Files (name, uri, size, checksum; bytes stored separately). Template lists requirements. Application (company, position, deadline, stage) has Checklist items (requirement, linked document, order). Settings hold name, size limit, lock, reminders.

Status is calculated, never stored: Ready (no expiry, or more than 30 days left), Expiring soon (30 days or less, including the expiry day), Expired (from the next day), Missing (checklist item with no document).

## Milestones
0. Web PDF test: merge, compress, limits (this one)
1. Shell, documents, expiry status
2. Applications and checklists
3. Packet builder
4. Encrypted backup, install and offline, reminders (`.ics` on web)
5. Native: PDF module, Face ID, notifications, TestFlight. Needs an Apple Developer account
6. Optional Google Drive sync

## Compression rules
- A page is a scan when images cover at least half of it and it has almost no visible text or line art. Only scans and photos are recompressed.
- Try the original first, then 200, 170, 144 and 120 dpi. Stop at the first that fits. 120 dpi is the floor.
- Keep the original page when recompressing would not make it smaller.
- Embedded JPEG photos lose their EXIF data (including GPS location).
- Password-protected and damaged files are reported by name, never skipped.
