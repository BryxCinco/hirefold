# Hirefold

Keeps job requirements on your own device and turns them into one ready-to-send PDF. One Expo codebase; the web version comes first.

**Status:** Milestone 0. The app is one test screen for merging and shrinking PDFs. Documents, applications and backup are not built yet. See the [design](docs/superpowers/specs/2026-12-26-hirefold-design.md).

## What is stored where

Nothing yet. Files you add stay in the browser tab's memory and are gone when you close or reload it. Nothing is uploaded: there is no server, account or analytics, and the content policy in `vercel.json` stops the page from connecting to any other site.

## Put it online with Vercel (browser only)

1. Go to [vercel.com/new](https://vercel.com/new) and sign in with GitHub.
2. Import the `hirefold` repository.
3. Press **Deploy**. The settings come from `vercel.json`.

Every later push to `main` updates the site.

## Commands

| Command | What it does |
|---|---|
| `npm ci` | Install, and copy pdf.js into `public/pdfjs` |
| `npm run web` | Run locally |
| `npm run build` | Build the static site into `dist` |
| `npm test` | Unit tests |
| `npm run typecheck` | TypeScript check |
| `npm run test:web` | Browser check of a finished build. Needs Playwright with Chromium, and poppler |

## Limits

See [Milestone 0 results](docs/milestone-0-results.md).
