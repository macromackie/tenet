/** Find each block of 100 or more tokens over 10 or more lines that copies an earlier block. */
import { listSourceFiles, locateOffset, readSources, runScopeCheck, walkStatements } from './lib/index.mjs';

const WINDOW = 100;
const MIN_LINES = 10;
const BASE = 1_000_003;
const CANDIDATES = 8;

/**
 * Append the comparable tokens of one source to the shared sequence. Comments, line breaks and
 * indentation are left out, and so are import statements; each gap gets a token that matches
 * nothing, so a copy never spans two files or a skipped statement.
 * @param {{ file: number, ids: number[], kinds: Map<string, number>, lines: number[], offsets: number[], ends: number[], owners: number[], source: import('./lib/read-source.mjs').Source, unique: { next: number } }} input
 */
function appendSource({ ends, file, ids, kinds, lines, offsets, owners, source, unique }) {
  const skipped = new Set();

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      if (statement.keyword === 'import' || statement.keyword === 'from') {
        for (let index = statement.from; index < statement.to; index += 1) {
          skipped.add(index);
        }
      }
    },
  });

  const gap = () => {
    unique.next -= 1;
    ids.push(unique.next);
    lines.push(0);
    ends.push(0);
    offsets.push(0);
    owners.push(file);
  };

  gap();

  for (const [index, token] of source.code.entries()) {
    if (skipped.has(index)) {
      if (ids.at(-1) >= 0) {
        gap();
      }
    } else if (['name', 'number', 'operator', 'string'].includes(token.kind)) {
      const key = `${token.kind}:${token.value}`;

      if (!kinds.has(key)) {
        kinds.set(key, kinds.size + 1);
      }

      ids.push(kinds.get(key));
      lines.push(token.line);
      ends.push(token.endLine);
      offsets.push(token.start);
      owners.push(file);
    }
  }
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const sources = await readSources({ files: await listSourceFiles({ scope }), scope });
    const state = { ends: [], ids: [], kinds: new Map(), lines: [], offsets: [], owners: [], unique: { next: 0 } };

    for (const [file, source] of sources.entries()) {
      appendSource({ ...state, file, source });
    }

    const { ends, ids, lines, offsets, owners } = state;
    const total = ids.length;
    const top = Array.from({ length: WINDOW - 1 }).reduce((power) => Math.imul(power, BASE), 1);
    const seen = new Map();
    const findings = [];
    let hash = 0;
    let negatives = 0;
    let matchedBefore = false;

    for (let index = 0; index < total; index += 1) {
      hash = (Math.imul(hash, BASE) + ids[index]) | 0;
      negatives += ids[index] < 0 ? 1 : 0;

      if (index >= WINDOW) {
        hash = (hash - Math.imul(ids[index - WINDOW], Math.imul(top, BASE))) | 0;
        negatives -= ids[index - WINDOW] < 0 ? 1 : 0;
      }

      const start = index - WINDOW + 1;

      if (start < 0 || negatives > 0) {
        matchedBefore = false;
        continue;
      }

      const key = hash;
      const earlier = (seen.get(key) ?? []).find((other) => ids.slice(other, other + WINDOW).every((id, offset) => id === ids[start + offset]));

      if (earlier === undefined) {
        seen.set(key, [...(seen.get(key) ?? []), start].slice(0, CANDIDATES));
        matchedBefore = false;
        continue;
      }

      if (!matchedBefore) {
        let length = WINDOW;

        while (earlier + length < start && start + length < total && ids[earlier + length] === ids[start + length] && ids[start + length] >= 0) {
          length += 1;
        }

        const spans = (from) => (ends[from + length - 1] ?? 0) - (lines[from] ?? 0) + 1;

        if (earlier + WINDOW <= start && spans(start) >= MIN_LINES && spans(earlier) >= MIN_LINES) {
          findings.push({ earlier, length, start });
        }
      }

      matchedBefore = true;
    }

    const located = [];

    for (const { earlier, length, start } of findings) {
      const owner = sources[owners[start] ?? 0];
      const other = sources[owners[earlier] ?? 0]?.path ?? '';

      located.push({
        ...locateOffset({ offset: offsets[start] ?? 0, text: owner?.text ?? '' }),
        label: `these ${length} tokens copy the block at line ${lines[earlier]} of \`${other}\`; write it once`,
        path: owner?.path ?? '',
      });
    }

    return located;
  },
});
