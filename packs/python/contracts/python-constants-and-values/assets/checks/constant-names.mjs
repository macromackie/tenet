/** Find each module-level constant, a number or string written in source, whose name is not SCREAMING_SNAKE_CASE. */
import { runCheck, walkStatements } from './lib/index.mjs';
import { readAssignment } from './read-assignment.mjs';

/**
 * The badly named literal constants of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ ancestors, statement }) => {
      const owned = ancestors.some((ancestor) => ancestor.keyword === 'class' || ancestor.keyword === 'def');
      const assignment = owned ? undefined : readAssignment({ source, statement });

      if (assignment?.literal === 'number' || assignment?.literal === 'string') {
        const bare = assignment.name.value.replace(/^_+/u, '');
        const dunder = assignment.name.value.startsWith('__') && assignment.name.value.endsWith('__');

        if (!dunder && bare !== '' && bare !== bare.toUpperCase()) {
          violations.push({ label: `\`${assignment.name.value}\` holds a literal and never changes; write the name in SCREAMING_SNAKE_CASE`, offset: assignment.name.start });
        }
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
