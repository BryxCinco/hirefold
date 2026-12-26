import type { InputFile } from '../pdf/types';

const unavailable = () => Promise.reject(new Error('This test runs in a browser only.'));

export const pickFiles: () => Promise<InputFile[]> = unavailable;
export const onFilesDropped = (_handler: (files: InputFile[]) => void) => () => {};
export const downloadPdf = (_bytes: Uint8Array, _name: string) => {};
export const canSharePdf = () => false;
export const sharePdf: (bytes: Uint8Array, name: string) => Promise<void> = unavailable;
export const copyText: (text: string) => Promise<void> = unavailable;
export const imageUrl = (_bytes: Uint8Array) => '';
export const releaseUrl = (_url: string) => {};
export const browserName = () => 'native';
