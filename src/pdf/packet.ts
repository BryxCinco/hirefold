import { degrees, EncryptedPDFError, PDFDocument } from '@cantoo/pdf-lib';

import { detectKind } from './fileKind';
import { jpegOrientation, stripJpegMetadata } from './jpeg';
import {
  PacketFileError,
  type FileKind,
  type InputFile,
  type OpenPdf,
  type PageFacts,
  type PdfPlatform,
  type RenderedPage,
} from './types';

const A4 = { short: 595.28, long: 841.89 };
const A4_LONG_INCHES = 11.69;

/** Tried in order. The last one is the lowest quality we call readable. */
export const LEVELS = [
  { dpi: 200, quality: 0.82 },
  { dpi: 170, quality: 0.75 },
  { dpi: 144, quality: 0.68 },
  { dpi: 120, quality: 0.6 },
] as const;

type PageKind = 'photo' | 'scan' | 'text';

export interface PageReport {
  fileName: string;
  /** 1-based page number within its own file. */
  page: number;
  kind: PageKind;
  before: number;
  after: number;
  recompressed: boolean;
}

export interface PacketResult {
  bytes: Uint8Array;
  inputBytes: number;
  /** Size after merging, before any recompression. */
  mergedBytes: number;
  limitBytes: number;
  fits: boolean;
  /** Dots per inch used for scans and photos, or null when nothing was recompressed. */
  dpi: number | null;
  pages: PageReport[];
}

interface Unit {
  file: InputFile;
  pageIndex: number;
  kind: PageKind;
  size: number;
  pdf?: { doc: PDFDocument; open: OpenPdf };
  image?: { kind: FileKind; bytes: Uint8Array };
}

export type Progress = (step: { stage: 'reading' | 'compressing'; done: number; total: number }) => void;

export function classifyPage(facts: PageFacts): 'scan' | 'text' {
  return facts.imageCoverage >= 0.5 && facts.visibleChars < 40 && facts.vectorOps < 200 ? 'scan' : 'text';
}

const save = (doc: PDFDocument) => doc.save({ useObjectStreams: true });

async function newDocument() {
  const doc = await PDFDocument.create();
  doc.setProducer('Hirefold');
  doc.setCreator('Hirefold');
  return doc;
}

async function readPdf(file: InputFile, platform: PdfPlatform): Promise<{ doc: PDFDocument; open: OpenPdf }> {
  let doc: PDFDocument;
  try {
    doc = await PDFDocument.load(file.bytes, { updateMetadata: false });
  } catch (error) {
    throw new PacketFileError(file.name, error instanceof EncryptedPDFError ? 'locked' : 'damaged');
  }
  let open: OpenPdf;
  try {
    open = await platform.openPdf(file.bytes);
  } catch (error) {
    const locked = error instanceof Error && error.name === 'PasswordException';
    throw new PacketFileError(file.name, locked ? 'locked' : 'damaged');
  }
  if (open.pageCount === 0 || open.pageCount !== doc.getPageCount()) {
    await open.close();
    throw new PacketFileError(file.name, 'damaged');
  }
  return { doc, open };
}

async function addImagePage(doc: PDFDocument, kind: 'jpeg' | 'png', bytes: Uint8Array, turn: number) {
  const image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
  const landscape = image.width > image.height;
  const width = landscape ? A4.long : A4.short;
  const height = landscape ? A4.short : A4.long;
  const scale = Math.min(width / image.width, height / image.height);
  const w = image.width * scale;
  const h = image.height * scale;
  const page = doc.addPage([width, height]);
  page.drawImage(image, { x: (width - w) / 2, y: (height - h) / 2, width: w, height: h });
  if (turn) page.setRotation(degrees(turn));
}

const TURN: Record<number, number> = { 1: 0, 3: 180, 6: 90, 8: 270 };

/** The photo as it will be embedded when nothing needs shrinking. */
async function prepareImage(file: InputFile, kind: FileKind, platform: PdfPlatform) {
  if (kind === 'png') return { kind, bytes: file.bytes };
  // Mirrored photos and HEIC cannot be embedded as they are.
  if (kind === 'jpeg' && jpegOrientation(file.bytes) in TURN) return { kind, bytes: file.bytes };
  const jpeg = await platform.toJpeg(file.bytes, kind, 4000, 0.92);
  return { kind: 'jpeg' as const, bytes: jpeg.bytes };
}

type Replacement = { rendered: RenderedPage } | { photo: Uint8Array };

async function assemble(units: Unit[], replacements: Map<Unit, Replacement>) {
  const out = await newDocument();

  // Copy each PDF's pages in one call so shared fonts are stored once.
  const copied = new Map<Unit, Awaited<ReturnType<PDFDocument['copyPages']>>[number]>();
  const byDoc = new Map<PDFDocument, Unit[]>();
  for (const unit of units) {
    if (!unit.pdf || replacements.has(unit)) continue;
    byDoc.set(unit.pdf.doc, [...(byDoc.get(unit.pdf.doc) ?? []), unit]);
  }
  for (const [doc, group] of byDoc) {
    const pages = await out.copyPages(doc, group.map((u) => u.pageIndex));
    group.forEach((unit, i) => copied.set(unit, pages[i]!));
  }

  for (const unit of units) {
    const replacement = replacements.get(unit);
    if (replacement && 'rendered' in replacement) {
      const { bytes, pointWidth, pointHeight } = replacement.rendered;
      const image = await out.embedJpg(bytes);
      const page = out.addPage([pointWidth, pointHeight]);
      page.drawImage(image, { x: 0, y: 0, width: pointWidth, height: pointHeight });
    } else if (replacement) {
      await addImagePage(out, 'jpeg', replacement.photo, 0);
    } else if (unit.image) {
      const { kind, bytes } = unit.image;
      if (kind === 'png') await addImagePage(out, 'png', bytes, 0);
      else await addImagePage(out, 'jpeg', stripJpegMetadata(bytes), TURN[jpegOrientation(bytes)] ?? 0);
    } else {
      out.addPage(copied.get(unit)!);
    }
  }
  return save(out);
}

export async function buildPacket(
  files: InputFile[],
  limitBytes: number,
  platform: PdfPlatform,
  onProgress: Progress = () => {},
): Promise<PacketResult> {
  const units: Unit[] = [];
  const opened: OpenPdf[] = [];

  try {
    for (const [index, file] of files.entries()) {
      onProgress({ stage: 'reading', done: index, total: files.length });
      if (file.bytes.length === 0) throw new PacketFileError(file.name, 'empty');
      const kind = detectKind(file.bytes);
      if (!kind) throw new PacketFileError(file.name, 'unsupported');

      if (kind === 'pdf') {
        const pdf = await readPdf(file, platform);
        opened.push(pdf.open);
        for (let pageIndex = 0; pageIndex < pdf.open.pageCount; pageIndex++) {
          const facts = await pdf.open.inspect(pageIndex).catch(() => {
            throw new PacketFileError(file.name, 'damaged');
          });
          units.push({ file, pageIndex, kind: classifyPage(facts), size: 0, pdf });
        }
      } else {
        const image = await prepareImage(file, kind, platform).catch(() => {
          throw new PacketFileError(file.name, kind === 'heic' ? 'unsupported' : 'damaged');
        });
        units.push({ file, pageIndex: 0, kind: 'photo', size: 0, image });
      }
      // Measured per page so we never swap a page for a bigger one.
      for (const unit of units.filter((u) => u.file === file)) {
        try {
          unit.size = (await assemble([unit], new Map())).length;
        } catch {
          throw new PacketFileError(file.name, 'damaged');
        }
      }
    }

    const merged = await assemble(units, new Map());
    let bytes: Uint8Array = merged;
    let dpi: number | null = null;
    let replacements = new Map<Unit, Replacement>();
    const shrinkable = units.filter((u) => u.kind !== 'text');

    if (merged.length > limitBytes) {
      const total = shrinkable.length * LEVELS.length;
      let done = 0;
      for (const level of LEVELS) {
        const attempt = new Map<Unit, Replacement>();
        for (const unit of shrinkable) {
          onProgress({ stage: 'compressing', done: done++, total });
          let replacement: Replacement;
          let size: number;
          if (unit.pdf) {
            const rendered = await unit.pdf.open.render(unit.pageIndex, level.dpi, level.quality);
            replacement = { rendered };
            size = rendered.bytes.length;
          } else {
            const { kind, bytes: source } = unit.image!;
            const photo = await platform.toJpeg(source, kind, Math.round(level.dpi * A4_LONG_INCHES), level.quality);
            replacement = { photo: photo.bytes };
            size = photo.bytes.length;
          }
          if (size < unit.size * 0.95) attempt.set(unit, replacement);
        }
        if (attempt.size === 0) continue;
        const candidate = await assemble(units, attempt);
        if (candidate.length < bytes.length) {
          bytes = candidate;
          dpi = level.dpi;
          replacements = attempt;
        }
        if (bytes.length <= limitBytes) break;
      }
    }

    return {
      bytes,
      inputBytes: files.reduce((n, f) => n + f.bytes.length, 0),
      mergedBytes: merged.length,
      limitBytes,
      fits: bytes.length <= limitBytes,
      dpi,
      pages: units.map((unit) => {
        const r = replacements.get(unit);
        return {
          fileName: unit.file.name,
          page: unit.pageIndex + 1,
          kind: unit.kind,
          before: unit.size,
          after: r ? ('rendered' in r ? r.rendered.bytes.length : r.photo.length) : unit.size,
          recompressed: r !== undefined,
        };
      }),
    };
  } finally {
    await Promise.all(opened.map((pdf) => pdf.close().catch(() => {})));
  }
}
