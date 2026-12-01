/** Find each root lint table that does not deny the Clippy groups `all`, `pedantic`, `nursery` and `cargo`, and each allowed lint without a comment. */
import { findEntry, isTable, lineOf, listRoots, readLevel } from './cargo-roots.mjs';
import { lookup, readCargo, runScopeCheck } from './lib/index.mjs';

const GROUPS = ['all', 'cargo', 'nursery', 'pedantic'];
const DENIED = new Set(['deny', 'forbid']);

/**
 * The missing group denials and the unexplained allows of one root.
 * @param {{ root: import('./cargo-roots.mjs').Root }} input
 * @returns {readonly import('./lib/run-check.mjs').Finding[]}
 */
function inspectRoot({ root }) {
  const { manifest } = root;
  const clippy = [...root.lints, 'clippy'];
  const findings = [];

  for (const group of GROUPS) {
    const level = readLevel({ value: lookup({ key: [...clippy, group], value: manifest.value }) });

    if (!DENIED.has(level)) {
      findings.push({ column: 1, label: `the Clippy group \`${group}\` is ${level === '' ? 'not set' : `\`${level}\``} in \`[${clippy.join('.')}]\`; set it to \`deny\``, line: lineOf({ key: [...clippy, group], manifest }), path: manifest.path });
    }
  }

  for (const tool of ['clippy', 'rust', 'rustdoc']) {
    const table = lookup({ key: [...root.lints, tool], value: manifest.value });

    for (const [lint, value] of Object.entries(isTable(table) ? table : {})) {
      const key = [...root.lints, tool, lint];
      if (readLevel({ value }) === 'allow' && (findEntry({ key, manifest })?.comments.length ?? 0) === 0) {
        findings.push({ column: 1, label: `\`${tool}::${lint}\` is allowed without a comment that gives the reason`, line: lineOf({ key, manifest }), path: manifest.path });
      }
    }
  }

  return findings;
}

await runScopeCheck({ inspect: async ({ scope }) => listRoots({ cargo: await readCargo({ scope }) }).flatMap((root) => inspectRoot({ root })) });
