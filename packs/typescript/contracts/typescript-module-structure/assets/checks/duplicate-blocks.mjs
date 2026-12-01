/** Find each block of 100 or more tokens over 10 or more lines that copies an earlier block. */
import process from 'node:process';
import { indexLines, listSourceFiles, printFindings, locateOffset, readSource } from './lib/index.mjs';

const WINDOW = 100;
const MIN_LINES = 10;
const BASE = 1_000_003;
const CANDIDATES = 8;

/**
 * The index of the last token of an `import` or `export ... from` statement that starts at `index`,
 * or -1 when the token starts no such statement.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findModuleStatementEnd({ code, index, partners }) {
  const [head, next] = [code[index], code[index + 1]];

  if (code[index - 1]?.value === '.' || head?.kind !== 'identifier') {
    return -1;
  }

  if (head.value === 'import' && next?.value !== '(' && next?.value !== '.') {
    let at = index + 1;

    while (at < code.length && code[at]?.kind !== 'string') {
      at += 1;
    }

    return at;
  }

  if (head.value === 'export' && (next?.value === '{' || next?.value === '*')) {
    let at = next.value === '{' ? (partners.get(index + 1) ?? index) + 1 : index + 2;

    at += code[at]?.value === 'as' ? 2 : 0;

    return code[at]?.value === 'from' && code[at + 1]?.kind === 'string' ? at + 1 : -1;
  }

  return -1;
}

/**
 * Append the comparable tokens of one source to the shared sequence. Imports and re-exports are
 * left out, and each gap gets an id that matches nothing, so a copy never spans two files.
 * @param {{ file: number, state: { ends: number[], ids: number[], kinds: Map<string, number>, lines: number[], offsets: number[], owners: number[], gap: number }, source: import('./lib/read-source.mjs').Source }} input
 */
function appendSource({ file, source, state }) {
  const { code, partners } = source;
  const lineOf = indexLines({ text: source.text });
  const { ends, ids, kinds, lines, offsets, owners } = state;
  const push = ({ id, line, offset }) => {
    ids.push(id);
    lines.push(line);
    offsets.push(offset);
    owners.push(file);
    ends.push(line);
  };
  const gap = () => {
    state.gap -= 1;
    push({ id: state.gap, line: 0, offset: 0 });
  };

  gap();

  for (let index = 0; index < code.length; index += 1) {
    const skipped = findModuleStatementEnd({ code, index, partners });

    if (skipped !== -1) {
      index = skipped;
      gap();
      continue;
    }

    const token = code[index];
    const key = `${token.kind}:${token.value}`;

    if (!kinds.has(key)) {
      kinds.set(key, kinds.size + 1);
    }

    push({ id: kinds.get(key), line: lineOf(token.start), offset: token.start });
    ends[ends.length - 1] = lineOf(token.end - 1);
  }
}

try {
  const scope = process.argv[2] ?? '.';
  const files = await listSourceFiles({ scope });
  const state = { ends: [], gap: 0, ids: [], kinds: new Map(), lines: [], offsets: [], owners: [] };
  const texts = [];

  for (const [file, name] of files.entries()) {
    const source = await readSource({ file: name, scope });

    texts.push(source.text);
    appendSource({ file, source, state });
  }

  const { ends, ids, lines, offsets, owners } = state;
  const top = Array.from({ length: WINDOW }).reduce((power) => Math.imul(power, BASE), 1);
  const seen = new Map();
  const findings = [];
  let hash = 0;
  let gaps = 0;
  let skipUntil = 0;

  for (let index = 0; index < ids.length; index += 1) {
    hash = (Math.imul(hash, BASE) + ids[index]) | 0;
    gaps += ids[index] < 0 ? 1 : 0;

    if (index >= WINDOW) {
      hash = (hash - Math.imul(ids[index - WINDOW], top)) | 0;
      gaps -= ids[index - WINDOW] < 0 ? 1 : 0;
    }

    const start = index - WINDOW + 1;

    if (start < 0 || gaps > 0) {
      continue;
    }

    const known = seen.get(hash) ?? [];
    const earlier = known.find((other) => other + WINDOW <= start && ids.slice(other, other + WINDOW).every((id, offset) => id === ids[start + offset]));

    if (known.length < CANDIDATES) {
      known.push(start);
      seen.set(hash, known);
    }

    if (earlier === undefined || start < skipUntil) {
      continue;
    }

    let length = WINDOW;

    while (earlier + length < start && ids[earlier + length] === ids[start + length] && ids[start + length] >= 0) {
      length += 1;
    }

    const lineCount = (from) => ends[from + length - 1] - lines[from] + 1;

    if (lineCount(start) >= MIN_LINES && lineCount(earlier) >= MIN_LINES) {
      const owner = files[owners[start]];
      const other = files[owners[earlier]];

      skipUntil = start + length;
      findings.push({
        ...locateOffset({ offset: offsets[start], text: texts[owners[start]] }),
        label: `these ${length} tokens over ${lineCount(start)} lines copy the block at line ${lines[earlier]} of \`${other}\`; write it once`,
        path: owner,
      });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
