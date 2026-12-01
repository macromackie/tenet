type ReadPageInput = { readonly cursor: string; readonly size?: number };

export const readPage = ({ cursor, size = 20 }: ReadPageInput): string => `${cursor}:${size}`;
