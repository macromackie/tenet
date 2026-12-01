export function parseIntent(text: string): number {
  // never parseFloat here
  return Math.trunc(Number(text));
}

export const note = 'parseInt and parseFloat are avoided';

export function parseWith(reader: { parseInt(text: string): number }, text: string): number {
  return reader.parseInt(text);
}
