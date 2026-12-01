export const BLOCK_SIZE = 64;

export function blockCount(bytes: number): number {
  return Math.ceil(bytes / BLOCK_SIZE);
}
