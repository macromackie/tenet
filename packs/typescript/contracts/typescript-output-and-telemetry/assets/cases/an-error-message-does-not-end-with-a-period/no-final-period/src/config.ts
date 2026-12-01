export function readPort(text: string): number {
  const port = Number(text);

  if (Number.isNaN(port)) {
    throw new Error(`read port: not a number ${JSON.stringify(text)}`);
  }

  if (port > 65535) {
    throw new RangeError('read port: above 65535');
  }

  return port;
}
