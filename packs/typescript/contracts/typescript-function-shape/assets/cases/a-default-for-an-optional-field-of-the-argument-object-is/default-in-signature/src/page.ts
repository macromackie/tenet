type ReadPageInput = { readonly cursor: string; readonly size?: number };

export function readPage({ cursor, size = 20 }: ReadPageInput): string {
  return `${cursor}:${size}`;
}
