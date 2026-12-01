type ReadPageInput = { readonly cursor: string; readonly size?: number };

export function readPage({ cursor, size }: ReadPageInput): string {
  const pageSize = size ?? 20;

  return `${cursor}:${pageSize}`;
}
