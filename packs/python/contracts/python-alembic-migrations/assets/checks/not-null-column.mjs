/** Find each `add_column` of a `NOT NULL` column without a server default. */
import { runCheck } from './lib/index.mjs';
import { readCalls } from './read-calls.mjs';
import { isRevisionFile } from './read-revision.mjs';

const OPERATIONS = new Set(['batch_op', 'op']);

/**
 * The `NOT NULL` columns added without a default in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const call of readCalls({ method: 'add_column', receivers: OPERATIONS, source })) {
    const tokens = code.slice(call.open, partners.get(call.open) ?? call.open);
    const isRequired = tokens.some((token, index) => token.value === 'nullable' && tokens[index + 1]?.value === '=' && tokens[index + 2]?.value === 'False');
    const hasDefault = tokens.some((token) => token.kind === 'name' && token.value === 'server_default');

    if (isRequired && !hasDefault) {
      violations.push({ label: 'this adds a `NOT NULL` column without `server_default=`, which fails on a table with rows', offset: code[call.first]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !isRevisionFile({ file }) });
