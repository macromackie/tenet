export type ParseResult = { error?: string; ok: boolean; value?: number };

export function parse(text: string): ParseResult {
  const value = Number(text);

  return Number.isNaN(value) ? { error: `not a number: ${text}`, ok: false } : { ok: true, value };
}

export function double(text: string): number {
  const result = parse(text);

  return result.ok ? (result.value as number) * 2 : 0;
}
