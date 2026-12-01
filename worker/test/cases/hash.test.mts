import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { blake3 } from '@noble/hashes/blake3.js';
import { bytesToHex } from '@noble/hashes/utils.js';
import { hashBytes, hashFile, hashSet } from '../../cases/index.mts';
import { makeProject } from '../sandbox/index.mts';

/** The published BLAKE3 test value of the empty input and of `abc`. */
const EMPTY = 'blake3:af1349b9f5f9a1a6a0404dea36dcc9499bcb25c9adc112b7cc9a93cae41f3262';
const ABC = 'blake3:6437b3ac38465133ffb63b75273a8db548c558465d79db03fd359c6cd5bd9d85';

async function checkFileHashMatchesKnownBlake3(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'abc.txt': 'abc', 'empty.txt': '' } });

  const abc = await hashFile({ path: `${root}/abc.txt` });
  const empty = await hashFile({ path: `${root}/empty.txt` });

  assert.equal(abc, ABC);
  assert.equal(empty, EMPTY);
}

function checkCrlfIsHashedAsIt(): void {
  const plain = Buffer.from('a\nb\n');
  const crlfBytes = Buffer.from('a\r\nb\r\n');
  const lf = hashBytes({ bytes: plain });
  const crlf = hashBytes({ bytes: crlfBytes });
  const crlfDigest = blake3(crlfBytes);
  const direct = bytesToHex(crlfDigest);

  assert.notEqual(crlf, lf);
  assert.equal(crlf, `blake3:${direct}`);
}

function checkLoneCrIsKept(): void {
  const plain = Buffer.from('a\nb\n');
  const loneBytes = Buffer.from('a\rb\r');
  const lf = hashBytes({ bytes: plain });
  const lone = hashBytes({ bytes: loneBytes });

  assert.notEqual(lone, lf);
}

function checkSetHashIsHashOf(): void {
  const lines = `b.txt\0${ABC}\ndir/a.txt\0${EMPTY}\n`;
  const lineBytes = Buffer.from(lines);
  const digest = blake3(lineBytes);
  const expected = `blake3:${bytesToHex(digest)}`;
  const nestedFirstHashes = new Map([['dir/a.txt', EMPTY], ['b.txt', ABC]]);
  const plainFirstHashes = new Map([['b.txt', ABC], ['dir/a.txt', EMPTY]]);

  const unsorted = hashSet({ hashes: nestedFirstHashes });
  const sorted = hashSet({ hashes: plainFirstHashes });

  assert.equal(unsorted, expected);
  assert.equal(sorted, expected);
}

void describe('hash', () => {
  // Clause (contract-format): Hashes are BLAKE3 over file bytes as they are, written as `blake3:<hex>`.
  void it('a file hash matches known BLAKE3 values', async (context) => await checkFileHashMatchesKnownBlake3(context));
  // Clause (contract-format): Hashes are BLAKE3 over file bytes as they are, written as `blake3:<hex>`.
  void it('CRLF is hashed as it is, unlike LF', () => checkCrlfIsHashedAsIt());
  // Clause (contract-format): Hashes are BLAKE3 over file bytes as they are, written as `blake3:<hex>`.
  void it('a lone CR is kept', () => checkLoneCrIsKept());
  // Clause (contract-format): Hashes are BLAKE3 over file bytes as they are, written as `blake3:<hex>`.
  void it('a set hash is the hash of sorted path NUL hash LF lines', () => checkSetHashIsHashOf());
});
