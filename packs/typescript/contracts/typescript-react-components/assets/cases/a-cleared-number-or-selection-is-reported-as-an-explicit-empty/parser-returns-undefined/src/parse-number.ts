export function parseNumber(text: string): number | undefined {
  return text.trim() === '' ? undefined : Number(text);
}
