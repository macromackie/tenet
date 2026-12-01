import { quote } from './quote.ts';

export function parsePort(text: string, source: string): number {
  const port = Number(text);

  if (!Number.isInteger(port)) {
    throw new Error(`parse port ${quote(text)} from ${quote(source)}: not an integer`);
  }

  return port;
}
