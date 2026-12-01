/** Find each executable file that does work at its top level beyond one final statement that runs the program. */
import { readStringBody, runCheck } from './lib/index.mjs';

/** @typedef {import('./lib/read-statements.mjs').Statement} Statement */

/**
 * Tell whether a statement is a plain assignment, an annotation or a docstring.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: Statement }} input
 * @returns {boolean}
 */
function isAssignment({ source, statement }) {
  const { code, partners } = source;
  const tokens = code.slice(statement.from, statement.to);

  if (tokens.every((token) => token.kind === 'string')) {
    return true;
  }

  for (let index = statement.from; index < statement.to; index += 1) {
    const token = code[index];

    if (token?.kind === 'operator' && token.value === '=') {
      return true;
    }

    index = ['(', '[', '{'].includes(token?.value ?? '') && token?.kind === 'operator' ? (partners.get(index) ?? index) : index;
  }

  return code[statement.from]?.kind === 'name' && code[statement.from + 1]?.value === ':';
}

/**
 * Tell whether a statement only declares: an import, a definition, an assignment, or an `if` or
 * `try` that holds only such statements.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: Statement }} input
 * @returns {boolean}
 */
function isDeclaration({ source, statement }) {
  const { keyword } = statement;

  if (['class', 'def', 'from', 'import', 'pass'].includes(keyword)) {
    return true;
  }

  if (keyword === '') {
    return isAssignment({ source, statement });
  }

  return (keyword === 'if' || keyword === 'try') && [statement, ...statement.branches].every((part) => part.body.every((inner) => isDeclaration({ source, statement: inner })));
}

/**
 * Tell whether an `if` statement is the test `__name__ == "__main__"` without other branches.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: Statement }} input
 * @returns {boolean}
 */
function isMainGuard({ source, statement }) {
  const words = source.code.slice(statement.from + 1, statement.to).filter((token) => !['(', ')'].includes(token.value)).map((token) => (token.kind === 'string' ? readStringBody({ token }) : token.value));
  const forward = words.join(' ') === '__name__ == __main__';
  const backward = words.join(' ') === '__main__ == __name__';

  return statement.keyword === 'if' && statement.branches.length === 0 && (forward || backward);
}

/**
 * Tell whether a statement runs the program: an expression statement or a `raise`.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: Statement }} input
 * @returns {boolean}
 */
function isRunner({ source, statement }) {
  return statement.keyword === 'raise' || (statement.keyword === '' && !isAssignment({ source, statement }));
}

/**
 * The top-level work of one executable source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  if (!source.text.startsWith('#!')) {
    return [];
  }

  const { code, statements } = source;
  const violations = [];

  for (const [index, statement] of statements.entries()) {
    const last = index === statements.length - 1;
    const guard = isMainGuard({ source, statement });
    const [only] = statement.body;
    const guarded = guard && statement.body.length === 1 && only !== undefined && isRunner({ source, statement: only });
    const runs = isRunner({ source, statement });
    const declares = isDeclaration({ source, statement });

    if (!declares && !(last && (guarded || runs))) {
      violations.push({ label: guard && last ? 'the body of `if __name__ == "__main__":` is one statement that runs the program' : 'this runs on import; put the work in `main()` and call it once, last', offset: code[statement.from]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
