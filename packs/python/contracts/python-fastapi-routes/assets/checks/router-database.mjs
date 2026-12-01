/** Find each database session import and each database statement in a `router.py` module. */
import path from 'node:path';
import { findImports, runCheck } from './lib/index.mjs';

const DATABASE_MODULES = new Set(['aiosqlite', 'asyncpg', 'databases', 'psycopg', 'psycopg2', 'sqlalchemy', 'sqlite3', 'sqlmodel']);
const DATABASE_LEAVES = new Set(['database', 'databases', 'db', 'session', 'sessions']);
const SESSION_NAME = /session|^(?:Async)?(?:Connection|Engine)$/iu;
const BUILDERS = new Set(['delete', 'insert', 'select', 'text', 'update']);

/**
 * Tell whether a module belongs to a database library or is a project database module.
 * @param {{ module: string }} input
 * @returns {boolean}
 */
function isDatabaseModule({ module }) {
  const parts = module.split('.');

  return DATABASE_MODULES.has(parts[0] ?? '') || DATABASE_LEAVES.has(parts.at(-1) ?? '');
}

/**
 * The session imports and statement builders of one router source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const imports = findImports({ source });
  const violations = [];
  const libraries = new Set(imports.filter((found) => found.name === '' && DATABASE_MODULES.has(found.module.split('.')[0] ?? '')).map((found) => found.bound));
  const builders = new Set(imports.filter((found) => found.name !== '' && ['sqlalchemy', 'sqlmodel'].includes(found.module.split('.')[0] ?? '') && BUILDERS.has(found.name)).map((found) => found.bound));

  for (const found of imports) {
    if (found.name !== '' && SESSION_NAME.test(found.name) && isDatabaseModule({ module: found.module })) {
      violations.push({ label: `\`${found.name}\` is a database session type; a router receives data from a service or query function`, offset: found.offset });
    }
  }

  code.forEach((token, index) => {
    const isBuilder = token.kind === 'name' && code[index + 1]?.value === '(' && code[index - 1]?.value !== '.' && builders.has(token.value);
    const isMember = token.kind === 'name' && code[index - 1]?.value === '.' && code[index - 2]?.kind === 'name' && code[index - 3]?.value !== '.' && libraries.has(code[index - 2]?.value ?? '') && BUILDERS.has(token.value) && code[index + 1]?.value === '(';

    if (isBuilder || isMember) {
      violations.push({ label: `\`${token.value}(...)\` builds a database statement; move it into queries.py`, offset: token.start });
    }
  });

  return violations;
}

await runCheck({ inspect, skip: (file) => path.posix.basename(file) !== 'router.py' });
