import { lookup } from 'node:dns/promises';
import { BlockList } from 'node:net';
import { Agent, fetch, type Response } from 'undici';

const NON_PUBLIC = new BlockList();

for (const [network, prefix] of [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 4], ['240.0.0.0', 4],
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, 'ipv4');
}

for (const [network, prefix] of [
  ['::', 127], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['2002::', 16], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8],
] as const) {
  NON_PUBLIC.addSubnet(network, prefix, 'ipv6');
}

type LookupCallback = (error: Error | null, address: string, family: number) => void;

export async function getPublic(target: URL, hopsLeft = 5): Promise<Response> {
  if (hopsLeft === 0) {
    throw new Error(`too many redirects at ${JSON.stringify(target.href)}`);
  }

  const { address, family } = await lookup(target.hostname);

  if (NON_PUBLIC.check(address, family === 6 ? 'ipv6' : 'ipv4')) {
    throw new Error(`refused address ${JSON.stringify(address)}`);
  }

  const pinned = new Agent({ connect: { lookup: (_host: string, _options: object, done: LookupCallback) => done(null, address, family) } });
  const response = await fetch(target, { dispatcher: pinned, redirect: 'manual' });
  const next = response.headers.get('location');

  return next === null ? response : getPublic(new URL(next, target), hopsLeft - 1);
}
