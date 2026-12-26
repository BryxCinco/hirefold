import type { InputFile } from '../pdf/types';

export const makeSamples = (): Promise<InputFile[]> => Promise.reject(new Error('Samples are made in a browser only.'));
