import { lookup } from 'node:dns/promises';

export async function fetchPreview(target: string): Promise<string> {
  const { address } = await lookup(new URL(target).hostname);

  if (address.startsWith('10.') || address.startsWith('127.') || address.startsWith('192.168.')) {
    throw new Error(`refused address ${JSON.stringify(address)}`);
  }

  return (await fetch(target, { redirect: 'follow' })).text();
}
