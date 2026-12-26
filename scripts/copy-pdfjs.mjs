// Copies pdf.js into public/ so the app serves it itself instead of using a CDN.
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = new URL('..', import.meta.url);
const from = new URL('node_modules/pdfjs-dist/', root);
const to = new URL('public/pdfjs/', root);
const path = (name, base) => fileURLToPath(new URL(name, base));

rmSync(to, { recursive: true, force: true });
mkdirSync(to, { recursive: true });
for (const name of ['pdf.min.mjs', 'pdf.worker.min.mjs']) {
  cpSync(path(`legacy/build/${name}`, from), path(name, to));
}
for (const name of ['cmaps', 'standard_fonts', 'wasm', 'iccs', 'LICENSE']) {
  cpSync(path(name, from), path(name, to), { recursive: true });
}
writeFileSync(
  path('loader.mjs', to),
  `import * as pdfjs from './pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = '/pdfjs/pdf.worker.min.mjs';
globalThis.hirefoldPdfJs = pdfjs;
`,
);
