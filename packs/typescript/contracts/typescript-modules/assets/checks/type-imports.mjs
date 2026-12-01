/** Find each import whose names are all types but that is not `import type`, and each that marks every name `type`. */
import { readImportedNames, readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether every use of a name outside its import is erased with the types. A name with no
 * use is not counted as a type.
 * @param {{ local: string, source: import('./lib/read-source.mjs').Source, statement: import('./module-statements.mjs').ModuleStatement }} input
 * @returns {boolean}
 */
function isUsedOnlyAsType({ local, source, statement }) {
  const start = statement.tokens[0]?.start ?? 0;
  const end = statement.tokens.at(-1)?.end ?? 0;
  const uses = source.tokens.filter((token, index) => token.kind === 'identifier' && token.value === local && (token.start < start || token.start >= end) && source.tokens[index - 1]?.value !== '.');

  return uses.length > 0 && uses.every((token) => token.blank);
}

/**
 * The import statements in one source whose type names are marked the wrong way.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const statement of readStatements({ source }).filter((entry) => entry.kind === 'import')) {
    const { names, typeOnly } = readImportedNames({ statement });
    const named = names.length > 0 && names.every((name) => name.style === 'named');
    const offset = statement.tokens[0]?.start ?? 0;

    if (typeOnly || !named) {
      continue;
    }

    if (names.every((name) => name.inlineType)) {
      violations.push({ label: 'every name here is marked `type`; write `import type` once instead', offset });
    } else if (names.every((name) => name.inlineType || isUsedOnlyAsType({ local: name.local, source, statement }))) {
      violations.push({ label: 'every name of this import is used only as a type; write `import type`', offset });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
