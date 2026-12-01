/** Find each place a `queries.py` module creates, commits or closes a database session. */
import path from 'node:path';
import { runCheck } from './lib/index.mjs';

const FACTORIES = new Set(['AsyncSession', 'Session', 'SessionLocal', 'async_sessionmaker', 'get_db', 'get_session', 'scoped_session', 'sessionmaker']);
const ENDINGS = new Set(['aclose', 'begin', 'close', 'commit']);
const SESSION_RECEIVER = /session|^db$/iu;

/**
 * The session creations, commits and closes of one queries source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  code.forEach((token, index) => {
    if (token.kind !== 'name' || code[index + 1]?.value !== '(') {
      return;
    }

    const receiver = code[index - 1]?.value === '.' ? code[index - 2]?.value ?? '' : undefined;
    const isCreation = FACTORIES.has(token.value);
    const isEnding = receiver !== undefined && ENDINGS.has(token.value) && (token.value === 'commit' || SESSION_RECEIVER.test(receiver));

    if (isCreation || isEnding) {
      violations.push({ label: `\`${token.value}(...)\` manages a database session; a query function uses the session its caller owns`, offset: token.start });
    }
  });

  return violations;
}

await runCheck({ inspect, skip: (file) => path.posix.basename(file) !== 'queries.py' });
