const SIGNATURES: readonly (readonly [string, readonly number[]])[] = [
  ['image/png', [0x89, 0x50, 0x4e, 0x47]],
  ['image/jpeg', [0xff, 0xd8, 0xff]],
];

export function serve(bytes: Uint8Array): Response {
  const match = SIGNATURES.find(([, magic]) => magic.every((value, index) => bytes[index] === value));

  return new Response(bytes, { headers: { 'content-type': match?.[0] ?? 'application/octet-stream' } });
}
