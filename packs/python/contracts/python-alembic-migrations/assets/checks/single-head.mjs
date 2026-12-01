/** Find each versions folder whose revisions have more than one head, and each two-parent revision that is not a merge. */
import path from 'node:path';
import { listSourceFiles, locateOffset, readSources, runScopeCheck } from './lib/index.mjs';
import { isEmptyFunction, isRevisionFile, readRevision } from './read-revision.mjs';

/**
 * The revisions under the scope, each with its file and source, grouped by versions folder.
 * @param {{ scope: string }} input
 * @returns {Promise<ReadonlyMap<string, { file: string, revision: import('./read-revision.mjs').Revision, source: import('./lib/read-source.mjs').Source }[]>>}
 */
async function readFolders({ scope }) {
  const folders = new Map();

  for (const source of await readSources({ files: await listSourceFiles({ scope, skip: (found) => !isRevisionFile({ file: found }) }), scope })) {
    const file = source.path;
    const revision = readRevision({ source });
    const folder = path.posix.dirname(file);

    if (revision !== undefined) {
      folders.set(folder, [...(folders.get(folder) ?? []), { file, revision, source }]);
    }
  }

  return folders;
}

/**
 * The findings of one versions folder.
 * @param {{ entries: readonly { file: string, revision: import('./read-revision.mjs').Revision, source: import('./lib/read-source.mjs').Source }[] }} input
 * @returns {readonly import('./lib/run-check.mjs').Finding[]}
 */
function inspectFolder({ entries }) {
  const parents = new Set(entries.flatMap((entry) => entry.revision.parents));
  const heads = entries.filter((entry) => !parents.has(entry.revision.revision));
  const findings = [];
  const at = (/** @type {typeof entries[number]} */ entry) => ({ ...locateOffset({ offset: entry.revision.revisionOffset, text: entry.source.text }), path: entry.file });

  if (heads.length > 1) {
    findings.push(...heads.map((entry) => ({ ...at(entry), label: `revision ${entry.revision.revision} is one of ${heads.length} heads; join them with \`alembic merge\`` })));
  }

  for (const entry of entries.filter((found) => found.revision.parents.length > 1 && !isEmptyFunction({ code: found.source.code, statement: found.revision.upgrade }))) {
    findings.push({ ...at(entry), label: `revision ${entry.revision.revision} has two parents and does work; keep a merge revision empty and do the work in a revision after it` });
  }

  return findings;
}

await runScopeCheck({
  inspect: async ({ scope }) => [...(await readFolders({ scope })).values()].flatMap((entries) => inspectFolder({ entries })),
});
