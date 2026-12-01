export const MAX_LINES = 50;

export const defaults = { retries: 3, trim: (text: string): string => text.trim() };

export type ParsedInvoice = { id: string; lines: string[] };

function readLine(text: string): string {
  return text.trim();
}

const splitLines = (text: string): string[] => text.split('\n');

export function parseInvoice(id: string, text: string): ParsedInvoice {
  return { id, lines: splitLines(text).slice(0, MAX_LINES).map(readLine) };
}
