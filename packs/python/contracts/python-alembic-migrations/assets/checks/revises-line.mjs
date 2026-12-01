/** Find each Alembic revision whose `down_revision` differs from the `Revises:` line of its docstring. */
import { runCheck } from './lib/index.mjs';
import { isRevisionFile, readRevision } from './read-revision.mjs';

/**
 * The mismatched revisions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const revision = readRevision({ source });

  if (revision === undefined) {
    return [];
  }

  const said = (revision.revises ?? []).toSorted().join(', ');
  const assigned = revision.parents.toSorted().join(', ');

  if (revision.revises !== undefined && said === assigned) {
    return [];
  }

  return [{ label: `\`down_revision\` names (${assigned}) but the docstring's \`Revises:\` line names (${said}); make them agree`, offset: revision.revisionOffset }];
}

await runCheck({ inspect, skip: (file) => !isRevisionFile({ file }) });
