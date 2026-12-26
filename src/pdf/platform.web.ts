import type * as PdfJs from 'pdfjs-dist';

import type { FileKind, JpegImage, PageFacts, PdfPlatform } from './types';

/** iPhone Safari refuses canvases above roughly 16.7 million pixels. */
const MAX_PIXELS = 16_000_000;

const MIME: Record<FileKind, string> = {
  jpeg: 'image/jpeg',
  png: 'image/png',
  heic: 'image/heic',
  pdf: 'application/pdf',
};

let library: Promise<typeof PdfJs> | undefined;

/** pdf.js is served from our own site (public/pdfjs), so it also works offline once cached. */
function loadPdfJs() {
  library ??= new Promise<typeof PdfJs>((resolve, reject) => {
    const script = document.createElement('script');
    script.type = 'module';
    script.src = '/pdfjs/loader.mjs';
    script.onload = () => resolve((globalThis as unknown as { hirefoldPdfJs: typeof PdfJs }).hirefoldPdfJs);
    script.onerror = () => {
      library = undefined;
      script.remove();
      reject(new Error('Could not load the PDF reader.'));
    };
    document.head.append(script);
  });
  return library;
}

async function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<JpegImage> {
  const { width, height } = canvas;
  const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', quality));
  // Safari keeps canvas memory until the canvas is emptied.
  canvas.width = 0;
  canvas.height = 0;
  if (!blob) throw new Error('This device ran out of memory for a page.');
  return { bytes: new Uint8Array(await blob.arrayBuffer()), width, height };
}

function whiteCanvas(width: number, height: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('This device ran out of memory for a page.');
  context.fillStyle = '#fff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  return { canvas, context };
}

type Matrix = [number, number, number, number, number, number];

const multiply = (m: Matrix, n: ArrayLike<number>): Matrix => [
  m[0] * n[0]! + m[2] * n[1]!,
  m[1] * n[0]! + m[3] * n[1]!,
  m[0] * n[2]! + m[2] * n[3]!,
  m[1] * n[2]! + m[3] * n[3]!,
  m[0] * n[4]! + m[2] * n[5]! + m[4],
  m[1] * n[4]! + m[3] * n[5]! + m[5],
];

const area = (m: ArrayLike<number>) => Math.abs(m[0]! * m[3]! - m[1]! * m[2]!);

export function factsFromOperators(
  ops: { fnArray: ArrayLike<number>; argsArray: ArrayLike<any> },
  OPS: typeof PdfJs.OPS,
  pageArea: number,
): PageFacts {
  let matrix: Matrix = [1, 0, 0, 1, 0, 0];
  let textMode = 0;
  const stack: { matrix: Matrix; textMode: number }[] = [];
  let covered = 0;
  let visibleChars = 0;
  let vectorOps = 0;

  for (let i = 0; i < ops.fnArray.length; i++) {
    const args = ops.argsArray[i];
    switch (ops.fnArray[i]) {
      case OPS.save:
        stack.push({ matrix, textMode });
        break;
      case OPS.restore:
      case OPS.paintFormXObjectEnd:
        ({ matrix, textMode } = stack.pop() ?? { matrix, textMode });
        break;
      case OPS.paintFormXObjectBegin:
        stack.push({ matrix, textMode });
        if (args?.[0]) matrix = multiply(matrix, args[0]);
        break;
      case OPS.transform:
        matrix = multiply(matrix, args);
        break;
      case OPS.setTextRenderingMode:
        textMode = args[0];
        break;
      case OPS.showText:
        // Mode 3 is the invisible text that OCR scanners put behind a picture.
        if (textMode !== 3 && textMode !== 7) {
          visibleChars += args[0].filter((g: any) => typeof g === 'object' && g?.unicode?.trim()).length;
        }
        break;
      case OPS.constructPath:
        vectorOps++;
        break;
      case OPS.paintImageXObject:
      case OPS.paintInlineImageXObject:
      case OPS.paintImageMaskXObject:
        covered += area(matrix);
        break;
      case OPS.paintImageXObjectRepeat:
        covered += area(matrix) * Math.abs(args[1] * args[2]) * (args[3].length / 2);
        break;
      case OPS.paintInlineImageXObjectGroup:
        for (const part of args[1]) covered += area(matrix) * area(part.transform);
        break;
    }
  }
  return { imageCoverage: Math.min(1, covered / pageArea), visibleChars, vectorOps };
}

export const pdfPlatform: PdfPlatform = {
  async openPdf(bytes) {
    const pdfjs = await loadPdfJs();
    const task = pdfjs.getDocument({
      data: bytes.slice(), // pdf.js takes ownership of the buffer
      cMapUrl: '/pdfjs/cmaps/',
      standardFontDataUrl: '/pdfjs/standard_fonts/',
      wasmUrl: '/pdfjs/wasm/',
      iccUrl: '/pdfjs/iccs/',
      verbosity: 0,
    });
    const doc = await task.promise;
    return {
      pageCount: doc.numPages,
      async inspect(pageIndex) {
        const page = await doc.getPage(pageIndex + 1);
        const [x1, y1, x2, y2] = page.view as Matrix;
        const facts = factsFromOperators(await page.getOperatorList(), pdfjs.OPS, Math.abs((x2 - x1) * (y2 - y1)));
        page.cleanup();
        return facts;
      },
      async render(pageIndex, dpi, quality) {
        const page = await doc.getPage(pageIndex + 1);
        const points = page.getViewport({ scale: 1 });
        const scale = Math.min(dpi / 72, Math.sqrt(MAX_PIXELS / (points.width * points.height)));
        const viewport = page.getViewport({ scale });
        const { canvas } = whiteCanvas(viewport.width, viewport.height);
        await page.render({ canvas, viewport }).promise;
        page.cleanup();
        return { ...(await canvasToJpeg(canvas, quality)), pointWidth: points.width, pointHeight: points.height };
      },
      close: () => task.destroy(),
    };
  },

  async toJpeg(bytes, kind, maxEdge, quality) {
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: MIME[kind] }));
    try {
      const image = new Image();
      image.src = url;
      await image.decode();
      const { naturalWidth: w, naturalHeight: h } = image;
      const scale = Math.min(1, maxEdge / Math.max(w, h), Math.sqrt(MAX_PIXELS / (w * h)));
      const { canvas, context } = whiteCanvas(w * scale, h * scale);
      context.imageSmoothingQuality = 'high';
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      return await canvasToJpeg(canvas, quality);
    } finally {
      URL.revokeObjectURL(url);
    }
  },
};
