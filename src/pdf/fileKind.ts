import type { FileKind } from './types';

const ascii = (bytes: Uint8Array, start: number, end: number) =>
  String.fromCharCode(...bytes.subarray(start, end));

/** Reads the file's own signature, because names and MIME types can be wrong. */
export function detectKind(bytes: Uint8Array): FileKind | null {
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpeg';
  if (bytes[0] === 0x89 && ascii(bytes, 1, 4) === 'PNG') return 'png';
  if (ascii(bytes, 4, 8) === 'ftyp' && /^(hei|hev|mif1|msf1)/.test(ascii(bytes, 8, 12))) return 'heic';
  // Some scanners write a few bytes before the PDF header.
  if (ascii(bytes, 0, 1024).includes('%PDF-')) return 'pdf';
  return null;
}
