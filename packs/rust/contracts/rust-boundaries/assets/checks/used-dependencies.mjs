/** Find each dependency of a `Cargo.toml` that no source file of its package names. */
import { runScopeCheck } from './lib/index.mjs';
import { lineOf, listDependencies, readPackageSources } from './package-sources.mjs';

/**
 * The crate names that a source writes first in a path: before a `::` that no `::` precedes, and
 * the names that follow `use` and `extern crate`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly string[]}
 */
function listPathRoots({ source }) {
  const { code } = source;
  const names = [];

  for (const [index, token] of code.entries()) {
    const continued = code[index - 1]?.value === '::' && (code[index - 2]?.kind === 'identifier' || ['>', '*'].includes(code[index - 2]?.value ?? ''));
    const imported = code[index - 1]?.value === 'use' || (code[index - 1]?.value === 'crate' && code[index - 2]?.value === 'extern');

    if (token.kind === 'identifier' && ((code[index + 1]?.value === '::' && !continued) || (imported && [';', 'as'].includes(code[index + 1]?.value ?? '')))) {
      names.push(token.name);
    }
  }

  return names;
}

/**
 * The unused dependencies of the whole scope.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const findings = [];

  for (const { package: owner, sources } of await readPackageSources({ scope })) {
    const used = new Set(sources.flatMap((source) => listPathRoots({ source })));

    for (const { key, name } of listDependencies({ manifest: owner.manifest })) {
      if (sources.length > 0 && !used.has(name)) {
        findings.push({ column: 1, label: `the dependency \`${key.at(-1)}\` is listed but no source file of the package uses it`, line: lineOf({ key, manifest: owner.manifest }), path: owner.manifest.path });
      }
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
