/** Find each module-level constant whose value is a literal number or string and whose name is not SCREAMING_SNAKE_CASE. */
import { runCheck } from './lib/index.mjs';
import { isTestFile, listConstDeclarators } from './value-tokens.mjs';

const SCREAMING_SNAKE = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/u;

/**
 * Whether the initializer tokens are one literal written in source: a number, a negative number,
 * a string or a template with no substitution.
 * @param {readonly import('./lib/tokenize-source.mjs').Token[]} tokens
 * @returns {boolean}
 */
function isLiteral(tokens) {
  const [first, second] = tokens;

  if (tokens.length === 2) {
    return first.value === '-' && second.kind === 'number';
  }

  const isPlainTemplate = first?.kind === 'template' && first.value.length >= 2 && first.value.endsWith('`') && !first.value.includes('${');

  return tokens.length === 1 && (first.kind === 'number' || first.kind === 'string' || isPlainTemplate);
}

/**
 * The module-level literal constants in one source that are not named in SCREAMING_SNAKE_CASE.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const declarator of listConstDeclarators({ source })) {
    const name = declarator.nameIndex === undefined ? undefined : code[declarator.nameIndex];
    const isLiteralConstant = declarator.isModuleLevel && isLiteral(code.slice(declarator.start, declarator.end));

    if (name !== undefined && isLiteralConstant && !SCREAMING_SNAKE.test(name.value)) {
      violations.push({ label: `\`${name.value}\` holds a value written in source; name it in SCREAMING_SNAKE_CASE`, offset: name.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: isTestFile });
