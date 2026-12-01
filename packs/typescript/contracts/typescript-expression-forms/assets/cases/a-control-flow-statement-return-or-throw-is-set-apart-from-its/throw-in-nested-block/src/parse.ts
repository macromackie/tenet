export function parse(text: string): number {
  const value = Number(text);

  if (Number.isNaN(value)) {
    const message = `not a number: ${text}`;
    throw new Error(message);
  }

  return value;
}
