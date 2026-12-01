export function parsePort(text: string): number {
  const port = Number(text);

  if (!Number.isInteger(port)) {
    throw new Error(`parse port ${JSON.stringify(text)}: not an integer`);
  }

  return port;
}
