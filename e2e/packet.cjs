// Browser check: builds real packets from the samples and inspects the downloaded PDF.
// Run after `npm run build`. Needs Playwright with Chromium, and pdfinfo/pdftotext (poppler).
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PDFDocument } = require('@cantoo/pdf-lib');
const { chromium } = require('playwright');
const { serve } = require('./serve.cjs');

const out = process.env.SHOTS_DIR ?? fs.mkdtempSync(path.join(os.tmpdir(), 'hirefold-'));

async function scenario(browser, url, { name, width, height, limit, fits, dark, slow }) {
  const context = await browser.newContext({ viewport: { width, height }, colorScheme: dark ? 'dark' : 'light' });
  const page = await context.newPage();
  const problems = [];
  const outside = [];
  page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
  page.on('pageerror', (e) => problems.push(String(e)));
  page.on('request', (r) => {
    if (!r.url().startsWith(url) && !/^(blob|data):/.test(r.url())) outside.push(r.url());
    if (r.method() !== 'GET') outside.push(`${r.method()} ${r.url()}`);
  });
  if (slow) await (await context.newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow });

  await page.goto(url);
  await page.getByRole('button', { name: 'Use 5 sample files' }).click();
  await page.getByText('5. sample-diploma.png').waitFor({ timeout: 20_000 });
  await page.getByLabel('Size limit in MB').fill(String(limit));
  await page.getByRole('button', { name: 'Make one PDF' }).click();
  await page.getByTestId('final-size').waitFor({ timeout: 40_000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download' }).click(),
  ]);
  const file = path.join(out, `${name}.pdf`);
  await download.saveAs(file);

  const size = fs.statSync(file).size;
  const shown = await page.getByTestId('final-size').innerText();
  const expected = size >= 1e6 ? `${(Math.ceil(size / 1e4) / 100).toFixed(2)} MB` : `${Math.ceil(size / 1000)} KB`;
  assert.equal(shown, expected, 'the size shown is the true size');
  assert.equal(size <= limit * 1e6, fits, `fits a ${limit} MB limit: ${size}`);
  assert.equal(await page.getByText('Over your').count(), fits ? 0 : 1);

  const info = execFileSync('pdfinfo', ['-l', '8', file], { encoding: 'utf8' });
  assert.match(info, /Pages:\s+8/);
  assert.equal(info.match(/595.28 x 841.89 pts \(A4\)/g).length, 8);
  // Resume pages keep real, selectable text at every limit.
  assert.match(execFileSync('pdftotext', ['-l', '1', file, '-'], { encoding: 'utf8' }), /Sample experience line 40/);

  const kinds = await page.getByText(/^Page \d, /).allInnerTexts();
  assert.deepEqual(kinds.map((k) => k.split(', ')[1]), ['text', 'text', 'scan', 'scan', 'scan', 'photo', 'photo', 'photo']);

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  assert.ok(overflow <= 0, `no sideways scrolling, got ${overflow}`);
  assert.deepEqual(problems, []);
  assert.deepEqual(outside, [], 'nothing leaves the site');
  await page.waitForTimeout(300);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: true });
  const lines = (await page.getByText(/after merging/).innerText()) + ' ' + (await page.getByText(/^(✓ Fits|Over your)/).innerText());
  await context.close();
  return `${name}: ${shown} | ${lines}`;
}

async function badFiles(browser, url) {
  const locked = await PDFDocument.create();
  locked.addPage();
  locked.encrypt({ userPassword: 'x', ownerPassword: 'y' });
  const files = [
    { name: 'locked.pdf', buffer: Buffer.from(await locked.save()), says: 'locked.pdf needs a password.' },
    { name: 'notes.pdf', buffer: Buffer.from('just text'), says: 'notes.pdf is not a file we can use here.' },
    { name: 'broken.jpg', buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0]), says: 'broken.jpg could not be read.' },
  ];
  const page = await browser.newPage();
  for (const { name, buffer, says } of files) {
    await page.goto(url);
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'Choose files' }).click();
    await (await chooser).setFiles({ name, mimeType: 'application/octet-stream', buffer });
    await page.getByRole('button', { name: 'Make one PDF' }).click();
    await page.getByText(says).waitFor({ timeout: 10_000 });
  }
  await page.close();
  return 'bad files: each one is named with a reason';
}

(async () => {
  const { server, url } = await serve();
  const browser = await chromium.launch();
  try {
    const only = process.argv[2]; // run one check by name, or all
    if (!only || only === 'bad-files') console.log(await badFiles(browser, url));
    const runs = [
      { name: 'phone-360-2mb', width: 360, height: 780, limit: 2, fits: true },
      { name: 'tablet-768-5mb-dark', width: 768, height: 1024, limit: 5, fits: true, dark: true },
      { name: 'desktop-1440-too-small', width: 1440, height: 900, limit: 0.3, fits: false },
    ];
    // One at a time: running together would distort the timings.
    for (const run of runs) if (!only || only === run.name) console.log(await scenario(browser, url, run));
    console.log(`Files: ${out}`);
  } finally {
    await browser.close();
    server.close();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
