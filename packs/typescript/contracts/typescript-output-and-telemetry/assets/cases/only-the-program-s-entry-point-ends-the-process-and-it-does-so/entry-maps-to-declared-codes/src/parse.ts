export function parseCount(text: string): number {
  const count = Number(text);

  if (!Number.isInteger(count)) {
    throw new Error(`parse count: not an integer ${JSON.stringify(text)}`);
  }

  return count;
}
