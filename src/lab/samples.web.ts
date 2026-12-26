import { PDFDocument, StandardFonts } from '@cantoo/pdf-lib';

import type { InputFile } from '../pdf/types';

const NOTICE = 'SAMPLE ONLY - NOT A REAL DOCUMENT';

/** Draws a fake paper form with camera-like grain, so it compresses like a real photo. */
async function paper(title: string, width: number, height: number, type: string, quality?: number, sideways = false) {
  const canvas = document.createElement('canvas');
  canvas.width = sideways ? height : width;
  canvas.height = sideways ? width : height;
  const c = canvas.getContext('2d')!;
  if (sideways) {
    // Stored lying down, like many phone photos. EXIF orientation 6 stands it up again.
    c.translate(0, width);
    c.rotate(-Math.PI / 2);
  }
  const u = width / 100;
  c.fillStyle = '#f4efe2';
  c.fillRect(0, 0, width, height);
  c.fillStyle = '#23324a';
  c.font = `bold ${u * 4.4}px sans-serif`;
  c.fillText(title, u * 8, u * 14);
  c.fillStyle = '#a33';
  c.font = `bold ${u * 3}px sans-serif`;
  c.fillText(NOTICE, u * 8, u * 20);
  c.fillStyle = '#222';
  // About 10pt type on an A4 page: the smallest text a reader must still make out.
  c.font = `${u * 1.7}px sans-serif`;
  for (let row = 0; row < 38; row++) {
    c.fillText(`${row + 1}. Sample line for JUAN SAMPLE, reference 0000-${1000 + row}, checked and filed.`, u * 8, u * (27 + row * 2.8));
  }
  c.setTransform(1, 0, 0, 1, 0, 0);
  const pixels = c.getImageData(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (Math.random() - 0.5) * 26;
    pixels.data[i]! += grain;
    pixels.data[i + 1]! += grain;
    pixels.data[i + 2]! += grain;
  }
  c.putImageData(pixels, 0, 0);
  const blob = await new Promise<Blob>((done) => canvas.toBlob((b) => done(b!), type, quality));
  canvas.width = canvas.height = 0;
  return new Uint8Array(await blob.arrayBuffer());
}

function markSideways(jpeg: Uint8Array) {
  const exif = [
    0xff, 0xe1, 0, 34, 0x45, 0x78, 0x69, 0x66, 0, 0, 0x49, 0x49, 42, 0, 8, 0, 0, 0,
    1, 0, 0x12, 1, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0, 0, 0, 0, 0,
  ];
  return new Uint8Array([...jpeg.subarray(0, 2), ...exif, ...jpeg.subarray(2)]);
}

async function resume() {
  const doc = await PDFDocument.create();
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (const heading of ['Juan Sample - Resume', 'Juan Sample - Work history']) {
    const page = doc.addPage([595.28, 841.89]);
    page.drawText(heading, { x: 50, y: 780, size: 20, font });
    page.drawText(NOTICE, { x: 50, y: 758, size: 10, font });
    for (let i = 0; i < 40; i++) {
      page.drawText(`Sample experience line ${i + 1}: answered calls and kept records.`, { x: 50, y: 730 - i * 16, size: 10, font });
    }
  }
  return doc.save();
}

async function scannedTranscript() {
  const doc = await PDFDocument.create();
  for (let i = 1; i <= 3; i++) {
    const scan = await doc.embedJpg(await paper(`TRANSCRIPT page ${i}`, 2480, 3508, 'image/jpeg', 0.9));
    doc.addPage([595.28, 841.89]).drawImage(scan, { width: 595.28, height: 841.89 });
  }
  return doc.save();
}

/** Five mixed files, about what a real applicant has. */
export async function makeSamples(): Promise<InputFile[]> {
  return [
    { name: 'sample-resume.pdf', bytes: await resume() },
    { name: 'sample-transcript-scan.pdf', bytes: await scannedTranscript() },
    { name: 'sample-clearance-photo.jpg', bytes: markSideways(await paper('CLEARANCE', 3024, 4032, 'image/jpeg', 0.9, true)) },
    { name: 'sample-certificate-photo.jpg', bytes: await paper('BIRTH CERTIFICATE', 3024, 4032, 'image/jpeg', 0.9) },
    { name: 'sample-diploma.png', bytes: await paper('DIPLOMA', 1000, 1414, 'image/png') },
  ];
}
