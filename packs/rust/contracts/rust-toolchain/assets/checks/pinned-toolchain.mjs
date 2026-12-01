/** Find each root with no `rust-toolchain.toml` that pins a version, and each workspace member without `lints.workspace = true`. */
import { lineOf, listRoots } from './cargo-roots.mjs';
import { existsInScope, folderOf, joinPath, lookup, readCargo, readManifest, runScopeCheck, skipUnreadable } from './lib/index.mjs';

const TOOLCHAIN = 'rust-toolchain.toml';
const PINNED = /^(?:\d+\.\d+(?:\.\d+)?|(?:stable|beta|nightly)-\d{4}-\d{2}-\d{2})$/u;

/**
 * The nearest `rust-toolchain.toml` at or above a folder, inside the scope, or undefined.
 * @param {{ folder: string, scope: string }} input
 * @returns {string | undefined}
 */
function findToolchain({ folder, scope }) {
  for (let current = folder; ; current = folderOf({ file: current })) {
    const file = joinPath({ folder: current, relative: TOOLCHAIN });

    if (existsInScope({ file, scope })) {
      return file;
    }

    if (current === '') {
      return;
    }
  }
}

/**
 * The toolchain finding of one root, if any. A toolchain file that cannot be parsed is skipped.
 * @param {{ root: import('./cargo-roots.mjs').Root, scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspectToolchain({ root, scope }) {
  const file = findToolchain({ folder: root.folder, scope });

  if (file === undefined) {
    return [{ column: 1, label: `no ${TOOLCHAIN} at or above this root; pin the toolchain version`, line: 1, path: root.manifest.path }];
  }

  const manifest = await skipUnreadable({ file, read: () => readManifest({ file, scope }) });

  if (manifest === undefined) {
    return [];
  }

  const channel = lookup({ key: ['toolchain', 'channel'], value: manifest.value });

  if (typeof channel === 'string' && PINNED.test(channel)) {
    return [];
  }

  return [{ column: 1, label: `the toolchain channel ${JSON.stringify(channel ?? '')} is not a version; pin one such as "1.85.0"`, line: lineOf({ key: ['toolchain', 'channel'], manifest }), path: file }];
}

/**
 * The members of a workspace root that do not inherit its lints.
 * @param {{ root: import('./cargo-roots.mjs').Root }} input
 * @returns {readonly import('./lib/run-check.mjs').Finding[]}
 */
function inspectMembers({ root }) {
  if (root.lints[0] !== 'workspace') {
    return [];
  }

  return root.members
    .filter(({ manifest }) => lookup({ key: ['lints', 'workspace'], value: manifest.value }) !== true)
    .map(({ manifest }) => ({ column: 1, label: 'this workspace member does not set `lints.workspace = true`', line: lineOf({ key: ['lints', 'workspace'], manifest }), path: manifest.path }));
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const findings = [];

    for (const root of listRoots({ cargo: await readCargo({ scope }) })) {
      findings.push(...(await inspectToolchain({ root, scope })), ...inspectMembers({ root }));
    }

    return findings;
  },
});
