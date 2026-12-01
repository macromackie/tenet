export function readPort(text: string): number {
  const port = Number(text);

  if (Number.isNaN(port)) {
    throw new Error('read port: not a number.');
  }

  return port;
}
