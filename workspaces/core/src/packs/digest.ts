import { createHash } from "node:crypto";

// Bun has SHA-256 but no BLAKE3. Two 32-byte hashes fit in one BLAKE3 root block,
// so pack identities need neither a chunk tree nor a runtime hashing dependency.
const iv = [
  0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19,
];
const permutation = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8];

function rotate(word: number, bits: number) {
  return (word >>> bits) | (word << (32 - bits));
}

function round(state: Buffer, message: Buffer) {
  const read = (index: number) => state.readUInt32LE(index * 4);
  const write = (index: number, word: number) => state.writeUInt32LE(word >>> 0, index * 4);
  function mix(a: number, b: number, c: number, d: number, pair: number) {
    write(a, read(a) + read(b) + message.readUInt32LE(pair * 8));
    write(d, rotate(read(d) ^ read(a), 16));
    write(c, read(c) + read(d));
    write(b, rotate(read(b) ^ read(c), 12));
    write(a, read(a) + read(b) + message.readUInt32LE(pair * 8 + 4));
    write(d, rotate(read(d) ^ read(a), 8));
    write(c, read(c) + read(d));
    write(b, rotate(read(b) ^ read(c), 7));
  }
  for (let i = 0; i < 4; i++) mix(i, i + 4, i + 8, i + 12, i);
  for (let i = 0; i < 4; i++)
    mix(i, 4 + ((i + 1) % 4), 8 + ((i + 2) % 4), 12 + ((i + 3) % 4), i + 4);
}

export function packDigest(implementation: string, descriptor: string): `b3:${string}` {
  const block = Buffer.concat([
    Buffer.from(implementation, "hex"),
    createHash("sha256").update(descriptor).digest(),
  ]);
  const state = Buffer.alloc(64);
  const flags = 1 | 2 | 8; // CHUNK_START, CHUNK_END and ROOT all apply to this block.
  const initial = [...iv, ...iv.slice(0, 4), 0, 0, 64, flags];
  initial.forEach((word, i) => state.writeUInt32LE(word, i * 4));
  for (let i = 0; i < 7; i++) {
    round(state, block);
    const words = permutation.map((index) => block.readUInt32LE(index * 4));
    words.forEach((word, index) => block.writeUInt32LE(word, index * 4));
  }
  const result = Buffer.alloc(32);
  for (let offset = 0; offset < 32; offset += 4) {
    const word = state.readUInt32LE(offset) ^ state.readUInt32LE(offset + 32);
    result.writeUInt32LE(word >>> 0, offset);
  }
  return `b3:${result.toString("hex")}`;
}
