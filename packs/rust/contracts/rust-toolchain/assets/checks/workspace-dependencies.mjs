/** Find each member dependency that sets its own version for a crate the workspace declares, or that two members both version. */
import { isTable, lineOf, listDependencies } from './cargo-roots.mjs';
import { lookup, readCargo, runScopeCheck } from './lib/index.mjs';

/**
 * Tell whether a dependency entry carries a version of its own.
 * @param {{ value: unknown }} input
 * @returns {boolean}
 */
function hasVersion({ value }) {
  return typeof value === 'string' || (isTable(value) && Object.hasOwn(value, 'version'));
}

/**
 * The dependency findings of one workspace.
 * @param {{ workspace: import('./lib/read-cargo.mjs').Workspace }} input
 * @returns {readonly import('./lib/run-check.mjs').Finding[]}
 */
function inspectWorkspace({ workspace }) {
  const declared = lookup({ key: ['workspace', 'dependencies'], value: workspace.manifest.value });
  const shared = new Set(Object.keys(isTable(declared) ? declared : {}));
  const entries = workspace.members.flatMap(({ manifest }) => listDependencies({ manifest }).map((dependency) => ({ ...dependency, manifest })));
  const versioned = entries.filter(({ value }) => hasVersion({ value }));
  const findings = [];

  for (const { key, manifest, name, value } of entries) {
    const inherits = isTable(value) && value.workspace === true && !hasVersion({ value });
    const owners = new Set(versioned.filter((other) => other.name === name).map((other) => other.manifest.path));
    const where = { column: 1, line: lineOf({ key, manifest }), path: manifest.path };

    if (shared.has(name) && !inherits) {
      findings.push({ ...where, label: `\`${name}\` is declared in [workspace.dependencies]; write \`${name}.workspace = true\`` });
    } else if (!shared.has(name) && hasVersion({ value }) && owners.size > 1) {
      findings.push({ ...where, label: `${owners.size} members each set a version of \`${name}\`; declare it once in [workspace.dependencies]` });
    }
  }

  return findings;
}

await runScopeCheck({ inspect: async ({ scope }) => (await readCargo({ scope })).workspaces.flatMap((workspace) => inspectWorkspace({ workspace })) });
