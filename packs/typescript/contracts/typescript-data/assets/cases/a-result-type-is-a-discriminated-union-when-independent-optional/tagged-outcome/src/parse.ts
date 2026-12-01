export type ParseResult = { ok: true; value: number } | { error: string; ok: false };

export function parse(text: string): ParseResult {
  const value = Number(text);

  return Number.isNaN(value) ? { error: `not a number: ${text}`, ok: false } : { ok: true, value };
}

export function describe(result: ParseResult): string {
  return result.ok ? `value ${result.value}` : result.error;
}
