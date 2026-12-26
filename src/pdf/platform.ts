import type { PdfPlatform } from './types';

/** Placeholder. The iPhone and Android version needs a native PDF module (Milestone 5). */
export const pdfPlatform: PdfPlatform = {
  openPdf: () => Promise.reject(new Error('PDF pages are not available on this platform yet.')),
  toJpeg: () => Promise.reject(new Error('Image conversion is not available on this platform yet.')),
};
