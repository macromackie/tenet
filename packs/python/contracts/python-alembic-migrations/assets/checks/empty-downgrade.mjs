/** Find each `downgrade()` that does nothing in a revision with one parent and says nothing about why. */
import { runCheck } from './lib/index.mjs';
import { isEmptyFunction, isRevisionFile, readRevision } from './read-revision.mjs';

/**
 * The silent empty downgrades of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const revision = readRevision({ source });
  const downgrade = revision?.downgrade;

  if (revision === undefined || downgrade === undefined || revision.parents.length > 1 || !isEmptyFunction({ code: source.code, statement: downgrade })) {
    return [];
  }

  const explained = source.tokens.some((token) => token.kind === 'comment' && token.line > downgrade.line && token.line <= downgrade.endLine);

  return explained ? [] : [{ label: 'this `downgrade()` reverses nothing and says nothing; reverse the upgrade, or say in a comment why nothing is reversed', offset: source.code[downgrade.from]?.start ?? 0 }];
}

await runCheck({ inspect, skip: (file) => !isRevisionFile({ file }) });
