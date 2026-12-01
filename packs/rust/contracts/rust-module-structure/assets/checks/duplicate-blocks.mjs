/** Find each block of 100 or more tokens over 10 or more lines that is a copy of an earlier block, in the same file or another. */
import { findItems, listSourceFiles, locateOffset, readSources, runScopeCheck } from './lib/index.mjs';

const WINDOW = 100;
const MIN_LINES = 10;
const BASE = 1_000_003n;
const MODULI = [2_147_483_629n, 2_147_483_587n];
const SKIPPED_KINDS = new Set(['mod', 'use']);

/**
 * The code tokens of one source that count as a block: everything except `use` and `mod;` declarations.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function readBlockTokens({ source }) {
  const skipped = new Set();

  for (const item of findItems({ source }).filter((found) => SKIPPED_KINDS.has(found.kind) && found.body === -1)) {
    for (let index = item.first; index <= item.end; index += 1) {
      skipped.add(index);
    }
  }

  return source.code.filter((_, index) => !skipped.has(index));
}

/**
 * The line of each token, counted from 1.
 * @param {{ text: string, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {readonly number[]}
 */
function readLines({ text, tokens }) {
  const lines = [];
  let line = 1;
  let scanned = 0;

  for (const token of tokens) {
    for (; scanned < token.start; scanned += 1) {
      line += text[scanned] === '\n' ? 1 : 0;
    }

    lines.push(line);
  }

  return lines;
}

/**
 * The windows of 100 tokens that span 10 lines, keyed by a rolling hash of their token ids.
 * @param {{ ids: Map<string, number>, tokens: readonly import('./lib/tokenize-source.mjs').Token[], text: string }} input
 * @returns {readonly { key: string, position: number }[]}
 */
function readWindows({ ids, tokens, text }) {
  const values = tokens.map((token) => {
    const id = ids.get(token.value) ?? ids.size + 1;

    ids.set(token.value, id);

    return BigInt(id);
  });
  const lines = readLines({ text, tokens });
  const powers = MODULI.map((modulus) => Array.from({ length: WINDOW }).reduce((power) => (power * BASE) % modulus, 1n));
  const hashes = MODULI.map(() => 0n);
  const windows = [];

  for (const [index, value] of values.entries()) {
    for (const [slot, modulus] of MODULI.entries()) {
      const leaving = index >= WINDOW ? (values[index - WINDOW] ?? 0n) * (powers[slot] ?? 1n) : 0n;

      hashes[slot] = ((((hashes[slot] ?? 0n) * BASE + value - leaving) % modulus) + modulus) % modulus;
    }

    const position = index - WINDOW + 1;

    if (position >= 0 && (lines[index] ?? 0) - (lines[position] ?? 0) + 1 >= MIN_LINES) {
      windows.push({ key: hashes.join(':'), position });
    }
  }

  return windows;
}

/**
 * The blocks that copy an earlier block.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const ids = new Map();
  const files = [];
  const groups = new Map();

  for (const source of await readSources({ files: await listSourceFiles({ scope }), scope })) {
    const file = source.path;
    const tokens = readBlockTokens({ source });

    files.push({ file, text: source.text, tokens });

    for (const { key, position } of readWindows({ ids, text: source.text, tokens })) {
      groups.set(key, [...(groups.get(key) ?? []), { file: files.length - 1, position }]);
    }
  }

  const copies = files.map(() => new Map());

  for (const group of groups.values()) {
    for (const [index, place] of group.entries()) {
      const original = group.slice(0, index).find((earlier) => earlier.file !== place.file || earlier.position + WINDOW <= place.position);

      if (original !== undefined) {
        copies[place.file]?.set(place.position, original);
      }
    }
  }

  const findings = [];

  for (const [fileIndex, positions] of copies.entries()) {
    const { file, text, tokens } = files[fileIndex] ?? { file: '', text: '', tokens: [] };

    for (const [position, original] of positions) {
      if (!positions.has(position - 1)) {
        const from = files[original.file];
        const line = locateOffset({ offset: from?.tokens[original.position]?.start ?? 0, text: from?.text ?? '' }).line;
        const label = `a block of ${WINDOW} or more tokens copies the block at ${from?.file}:${line}; declare it once and call it`;

        findings.push({ ...locateOffset({ offset: tokens[position]?.start ?? 0, text }), label, path: file });
      }
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
