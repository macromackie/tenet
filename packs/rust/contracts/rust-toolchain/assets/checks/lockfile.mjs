/** Find each workspace root, or package outside a workspace, that has dependencies and no `Cargo.lock` beside it. */
import { listDependencies, listRoots } from './cargo-roots.mjs';
import { existsInScope, joinPath, lookup, readCargo, runScopeCheck } from './lib/index.mjs';

/**
 * The roots of the scope that have dependencies and no lockfile.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const findings = [];

  for (const root of listRoots({ cargo: await readCargo({ scope }) })) {
    const shared = lookup({ key: ['workspace', 'dependencies'], value: root.manifest.value });
    const manifests = [root.manifest, ...root.members.map((member) => member.manifest)];
    const depends = manifests.some((manifest) => listDependencies({ manifest }).length > 0) || Object.keys(shared ?? {}).length > 0;

    if (depends && !existsInScope({ file: joinPath({ folder: root.folder, relative: 'Cargo.lock' }), scope })) {
      findings.push({ column: 1, label: 'this root has dependencies and no Cargo.lock beside it; commit the lockfile', line: 1, path: root.manifest.path });
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
