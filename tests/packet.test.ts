import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';
import { describe, expect, it, vi } from 'vitest';

import { detectKind } from '../src/pdf/fileKind';
import { jpegOrientation, stripJpegMetadata } from '../src/pdf/jpeg';
import { buildPacket, classifyPage, LEVELS } from '../src/pdf/packet';
import type { PageFacts, PdfPlatform } from '../src/pdf/types';

/** Smallest header pdf-lib accepts, padded to a chosen size. */
function fakeJpeg(size: number, width = 100, height = 140) {
  const bytes = new Uint8Array(size);
  bytes.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, height >> 8, height & 255, width >> 8, width & 255, 3]);
  bytes.set([1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xda], 12);
  for (let i = 23; i < size - 2; i++) bytes[i] = (i * 7919) % 251;
  bytes.set([0xff, 0xd9], size - 2);
  return bytes;
}

function withExif(jpeg: Uint8Array, orientation: number) {
  const tiff = [0x49, 0x49, 42, 0, 8, 0, 0, 0, 1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, orientation, 0, 0, 0, 0, 0, 0, 0];
  const secret = [...'GPS-SECRET'].map((c) => c.charCodeAt(0));
  const body = [0x45, 0x78, 0x69, 0x66, 0, 0, ...tiff, ...secret];
  return new Uint8Array([0xff, 0xd8, 0xff, 0xe1, 0, body.length + 2, ...body, ...jpeg.subarray(2)]);
}

async function pdf(texts: string[], imageSize = 0) {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const text of texts) {
    const page = doc.addPage([400, 600]);
    if (imageSize) page.drawImage(await doc.embedJpg(fakeJpeg(imageSize)), { width: 400, height: 600 });
    page.drawText(text, { font, size: 12, x: 20, y: 300 });
  }
  return doc.save();
}

const SCAN: PageFacts = { imageCoverage: 1, visibleChars: 0, vectorOps: 0 };
const TEXT: PageFacts = { imageCoverage: 0, visibleChars: 900, vectorOps: 3 };

/** Sizes shrink with dpi, so the ladder can be tested without a browser. */
function platform(facts: PageFacts, bytesPerDpi = 200): PdfPlatform {
  return {
    async openPdf(bytes) {
      const pageCount = (await PDFDocument.load(bytes)).getPageCount();
      return {
        pageCount,
        inspect: async () => facts,
        render: async (_page, dpi) => ({
          bytes: fakeJpeg(dpi * bytesPerDpi), width: 100, height: 140, pointWidth: 400, pointHeight: 600,
        }),
        close: async () => {},
      };
    },
    toJpeg: async (_bytes, _kind, maxEdge) => ({
      bytes: fakeJpeg(Math.round((maxEdge / 11.69) * bytesPerDpi)), width: 100, height: 140,
    }),
  };
}

const MB = 1_000_000;

describe('buildPacket', () => {
  it('merges PDFs and photos in order and reports the true size', async () => {
    const files = [
      { name: 'a.pdf', bytes: await pdf(['one', 'two']) },
      { name: 'b.jpg', bytes: fakeJpeg(5000) },
      { name: 'c.pdf', bytes: await pdf(['three']) },
    ];
    const result = await buildPacket(files, 2 * MB, platform(TEXT));
    expect(result.pages.map((p) => `${p.fileName}:${p.page}`)).toEqual(['a.pdf:1', 'a.pdf:2', 'b.jpg:1', 'c.pdf:1']);
    expect((await PDFDocument.load(result.bytes)).getPages().map((p) => Math.round(p.getWidth()))).toEqual([400, 400, 595, 400]);
    expect(result).toMatchObject({ fits: true, dpi: null });
    expect(result.mergedBytes).toBe(result.bytes.length);
    expect(result.inputBytes).toBe(files.reduce((n, f) => n + f.bytes.length, 0));
  });

  it('stops at the best quality that fits', async () => {
    const files = [{ name: 'scan.pdf', bytes: await pdf(['', ''], 300_000) }];
    const result = await buildPacket(files, 70_000, platform(SCAN));
    expect(result.dpi).toBe(170);
    expect(result.fits).toBe(true);
    expect(result.bytes.length).toBeLessThanOrEqual(70_000);
  });

  it('says so when the readable minimum is still too big', async () => {
    const files = [{ name: 'scan.pdf', bytes: await pdf(['', ''], 300_000) }];
    const result = await buildPacket(files, 10_000, platform(SCAN));
    expect(result.fits).toBe(false);
    expect(result.dpi).toBe(LEVELS.at(-1)!.dpi);
    expect(result.bytes.length).toBeGreaterThan(10_000);
  });

  it('never recompresses text pages, even over the limit', async () => {
    const p = platform(TEXT);
    const result = await buildPacket([{ name: 'cv.pdf', bytes: await pdf(['hi'], 50_000) }], 1000, p);
    expect(result.fits).toBe(false);
    expect(result.pages[0]).toMatchObject({ kind: 'text', recompressed: false });
  });

  it('keeps a page when recompressing would make it bigger', async () => {
    const files = [{ name: 'small.pdf', bytes: await pdf([''], 5000) }];
    const result = await buildPacket(files, 1000, platform(SCAN));
    expect(result).toMatchObject({ dpi: null, fits: false });
    expect(result.bytes.length).toBe(result.mergedBytes);
  });

  it.each([
    ['empty', new Uint8Array()],
    ['unsupported', new TextEncoder().encode('hello there')],
    ['damaged', new TextEncoder().encode('%PDF-1.7 broken')],
  ])('names the file that is %s', async (problem, bytes) => {
    await expect(buildPacket([{ name: 'bad.pdf', bytes }], MB, platform(TEXT))).rejects.toMatchObject({
      fileName: 'bad.pdf',
      problem,
    });
  });

  it('reports a password-protected PDF as locked', async () => {
    const doc = await PDFDocument.create();
    doc.addPage();
    doc.encrypt({ userPassword: 'x', ownerPassword: 'y' });
    await expect(
      buildPacket([{ name: 'nbi.pdf', bytes: await doc.save() }], MB, platform(TEXT)),
    ).rejects.toMatchObject({ problem: 'locked' });
  });

  it('closes every opened PDF, also after an error', async () => {
    const close = vi.fn(async () => {});
    const base = platform(TEXT);
    const p: PdfPlatform = { ...base, openPdf: async (b) => ({ ...(await base.openPdf(b)), close }) };
    const files = [{ name: 'a.pdf', bytes: await pdf(['a']) }, { name: 'b', bytes: new Uint8Array() }];
    await expect(buildPacket(files, MB, p)).rejects.toThrow();
    expect(close).toHaveBeenCalledOnce();
  });

  it('turns sideways phone photos and removes their location data', async () => {
    const result = await buildPacket([{ name: 'id.jpg', bytes: withExif(fakeJpeg(3000), 6) }], MB, platform(SCAN));
    expect((await PDFDocument.load(result.bytes)).getPage(0).getRotation().angle).toBe(90);
    expect(new TextDecoder('latin1').decode(result.bytes)).not.toContain('GPS-SECRET');
  });
});

describe('page and file checks', () => {
  it('treats OCR scans as scans and designed pages as text', () => {
    expect(classifyPage(SCAN)).toBe('scan');
    expect(classifyPage({ imageCoverage: 1, visibleChars: 800, vectorOps: 0 })).toBe('text');
    expect(classifyPage({ imageCoverage: 1, visibleChars: 0, vectorOps: 5000 })).toBe('text');
  });

  it('reads signatures, not names', () => {
    expect(detectKind(fakeJpeg(100))).toBe('jpeg');
    expect(detectKind(new TextEncoder().encode('\n%PDF-1.4'))).toBe('pdf');
    expect(detectKind(new TextEncoder().encode('0000ftypheic'))).toBe('heic');
    expect(detectKind(new TextEncoder().encode('PK zip'))).toBeNull();
  });

  it('reads orientation and strips EXIF', () => {
    const photo = withExif(fakeJpeg(200), 8);
    expect(jpegOrientation(photo)).toBe(8);
    expect(jpegOrientation(fakeJpeg(200))).toBe(1);
    expect(stripJpegMetadata(photo)).toEqual(fakeJpeg(200));
  });
});
