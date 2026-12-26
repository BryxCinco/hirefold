/** 1 MB is 1,000,000 bytes: the stricter reading, so a packet that fits here fits on any site. */
export const MB = 1_000_000;

export function formatBytes(bytes: number): string {
  if (bytes >= MB) return `${(Math.ceil(bytes / 10_000) / 100).toFixed(2)} MB`;
  return `${Math.ceil(bytes / 1000)} KB`;
}
