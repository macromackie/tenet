/** Find each index created or dropped without `CONCURRENTLY` on a table the revision does not create or drop itself. */
import { readStringBody, runCheck } from './lib/index.mjs';
import { readCalls } from './read-calls.mjs';
import { isRevisionFile } from './read-revision.mjs';

const OPERATIONS = new Set(['op']);
const INDEX_SQL = /\b(?:create\s+(?:unique\s+)?index|drop\s+index)\b/iu;
const SQL_TABLE = /\bon\s+(?:only\s+)?"?(?<table>[\w.]+)"?/iu;

/**
 * The tables that a revision creates or drops, which are empty while it runs.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<string | undefined>}
 */
function readNewTables({ source }) {
  const calls = ['create_table', 'drop_table'].flatMap((method) => readCalls({ method, receivers: OPERATIONS, source }));

  return new Set(calls.map((call) => call.positional[0]));
}

/**
 * The index operations of one source that lock a populated table.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const fresh = readNewTables({ source });
  const label = 'this index operation blocks writes to a populated table; run it concurrently';
  const violations = [];

  for (const call of ['create_index', 'drop_index'].flatMap((method) => readCalls({ method, receivers: OPERATIONS, source }))) {
    const keyword = call.keywords.get('table_name');
    const table = keyword?.length === 1 && keyword[0]?.kind === 'string' ? readStringBody({ token: keyword[0] }) : call.positional[1];
    const isConcurrent = call.keywords.get('postgresql_concurrently')?.map((token) => token.value).join('') === 'True';

    if (!isConcurrent && (table === undefined || !fresh.has(table))) {
      violations.push({ label, offset: source.code[call.first]?.start ?? 0 });
    }
  }

  for (const token of source.code.filter((found) => found.kind === 'string' && INDEX_SQL.test(readStringBody({ token: found })))) {
    const text = readStringBody({ token });

    if (!/\bconcurrently\b/iu.test(text) && !fresh.has(SQL_TABLE.exec(text)?.groups?.table)) {
      violations.push({ label, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !isRevisionFile({ file }) });
