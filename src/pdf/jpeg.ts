interface Segment {
  marker: number;
  start: number;
  end: number;
}

/** Header segments up to the start of the image data. */
function headerSegments(bytes: Uint8Array): { segments: Segment[]; dataStart: number } {
  const segments: Segment[] = [];
  let at = 2;
  while (at + 4 <= bytes.length && bytes[at] === 0xff) {
    const marker = bytes[at + 1]!;
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xda) break;
    const end = at + 2 + ((bytes[at + 2]! << 8) | bytes[at + 3]!);
    if (end > bytes.length) break;
    segments.push({ marker, start: at, end });
    at = end;
  }
  return { segments, dataStart: at };
}

/** EXIF orientation, 1 to 8. Returns 1 when there is none. */
export function jpegOrientation(bytes: Uint8Array): number {
  for (const { marker, start, end } of headerSegments(bytes).segments) {
    if (marker !== 0xe1 || String.fromCharCode(...bytes.subarray(start + 4, start + 8)) !== 'Exif') continue;
    const view = new DataView(bytes.buffer, bytes.byteOffset + start + 10, end - start - 10);
    if (view.byteLength < 14) return 1;
    const little = view.getUint16(0) === 0x4949;
    const ifd = view.getUint32(4, little);
    if (ifd + 2 > view.byteLength) return 1;
    const count = view.getUint16(ifd, little);
    for (let i = 0; i < count; i++) {
      const entry = ifd + 2 + i * 12;
      if (entry + 12 > view.byteLength) return 1;
      if (view.getUint16(entry, little) === 0x0112) {
        const value = view.getUint16(entry + 8, little);
        return value >= 1 && value <= 8 ? value : 1;
      }
    }
  }
  return 1;
}

/**
 * Drops EXIF, XMP, IPTC and comments (which can hold GPS location) without
 * touching the picture. JFIF, ICC colour and Adobe colour segments stay.
 */
export function stripJpegMetadata(bytes: Uint8Array): Uint8Array {
  const { segments, dataStart } = headerSegments(bytes);
  const keep = segments.filter(({ marker }) => {
    const isApp = marker >= 0xe0 && marker <= 0xef;
    return marker !== 0xfe && (!isApp || marker === 0xe0 || marker === 0xe2 || marker === 0xee);
  });
  const parts = [bytes.subarray(0, 2), ...keep.map((s) => bytes.subarray(s.start, s.end)), bytes.subarray(dataStart)];
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}
