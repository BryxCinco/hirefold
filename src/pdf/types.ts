export type FileKind = 'pdf' | 'jpeg' | 'png' | 'heic';

export interface InputFile {
  name: string;
  bytes: Uint8Array;
}

export interface PageFacts {
  /** Share of the page covered by images, 0 to 1. */
  imageCoverage: number;
  visibleChars: number;
  vectorOps: number;
}

export interface JpegImage {
  bytes: Uint8Array;
  width: number;
  height: number;
}

export interface RenderedPage extends JpegImage {
  /** Displayed page size in PDF points. */
  pointWidth: number;
  pointHeight: number;
}

export interface OpenPdf {
  pageCount: number;
  inspect(pageIndex: number): Promise<PageFacts>;
  render(pageIndex: number, dpi: number, quality: number): Promise<RenderedPage>;
  close(): Promise<void>;
}

/** What each platform must provide. Web uses pdf.js and canvas. */
export interface PdfPlatform {
  openPdf(bytes: Uint8Array): Promise<OpenPdf>;
  /** Decodes an image, applies its orientation, and returns a JPEG no larger than maxEdge. */
  toJpeg(bytes: Uint8Array, kind: FileKind, maxEdge: number, quality: number): Promise<JpegImage>;
}

export type FileProblem = 'locked' | 'damaged' | 'unsupported' | 'empty';

export class PacketFileError extends Error {
  constructor(
    readonly fileName: string,
    readonly problem: FileProblem,
  ) {
    super(`File problem: ${problem}`);
    this.name = 'PacketFileError';
  }
}
