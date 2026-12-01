export async function fetchPreview(target: string): Promise<string> {
  const { hostname } = new URL(target);

  if (hostname === 'localhost' || hostname.startsWith('10.') || hostname.startsWith('192.168.')) {
    throw new Error(`refused host ${JSON.stringify(hostname)}`);
  }

  return (await fetch(target)).text();
}
