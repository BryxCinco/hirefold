import type { InputFile } from '../pdf/types';

const read = (files: Iterable<File>): Promise<InputFile[]> =>
  Promise.all([...files].map(async (f) => ({ name: f.name, bytes: new Uint8Array(await f.arrayBuffer()) })));

export function pickFiles(): Promise<InputFile[]> {
  return new Promise((resolve, reject) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = 'application/pdf,image/jpeg,image/png,image/heic,.pdf,.jpg,.jpeg,.png,.heic';
    input.hidden = true;
    const finish = () => input.remove();
    input.onchange = () => {
      read(input.files ?? []).then(resolve, reject);
      finish();
    };
    input.oncancel = () => {
      resolve([]);
      finish();
    };
    document.body.append(input); // Safari ignores inputs outside the page
    input.click();
  });
}

export function onFilesDropped(handler: (files: InputFile[]) => void) {
  const over = (event: DragEvent) => event.preventDefault();
  const drop = (event: DragEvent) => {
    event.preventDefault();
    if (event.dataTransfer?.files.length) void read(event.dataTransfer.files).then(handler);
  };
  window.addEventListener('dragover', over);
  window.addEventListener('drop', drop);
  return () => {
    window.removeEventListener('dragover', over);
    window.removeEventListener('drop', drop);
  };
}

const pdfFile = (bytes: Uint8Array, name: string) => new File([bytes as BlobPart], name, { type: 'application/pdf' });

export function downloadPdf(bytes: Uint8Array, name: string) {
  const url = URL.createObjectURL(pdfFile(bytes, name));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export const canSharePdf = () =>
  typeof navigator !== 'undefined' && !!navigator.canShare?.({ files: [pdfFile(new Uint8Array(1), 'a.pdf')] });

export async function sharePdf(bytes: Uint8Array, name: string) {
  try {
    await navigator.share({ files: [pdfFile(bytes, name)] });
  } catch (error) {
    if ((error as Error).name !== 'AbortError') throw error; // closing the sheet is not a failure
  }
}

export const copyText = (text: string) => navigator.clipboard.writeText(text);
export const imageUrl = (bytes: Uint8Array) => URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }));
export const releaseUrl = (url: string) => URL.revokeObjectURL(url);
export const browserName = () => navigator.userAgent;
