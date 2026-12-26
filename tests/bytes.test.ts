import { expect, it } from 'vitest';

import { formatBytes } from '../src/ui/bytes';

it('never rounds a size down', () => {
  expect(formatBytes(2_000_001)).toBe('2.01 MB');
  expect(formatBytes(2_000_000)).toBe('2.00 MB');
  expect(formatBytes(1200)).toBe('2 KB');
});
