/** Find each `if` with an `else` block whose whole condition is negated, and each loop body that ends with `continue`. */
import { findBody, splitStatements } from './blocks.mjs';
import { runCheck } from './lib/index.mjs';

const BINARY = new Set(['!=', '%', '&&', '/', '<', '<<', '<=', '==', '>', '>=', '>>', '^', '||', '..', '..=']);
const AMBIGUOUS = new Set(['&', '*', '+', '-', '|']);
const COMPARISONS = new Set(['<', '<=', '==', '>', '>=']);

/**
 * Tell whether a token can end an operand, so that an operator after it is binary.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function endsOperand({ token }) {
  return token !== undefined && (['char', 'identifier', 'number', 'string'].includes(token.kind) || [')', ']', '?', '}'].includes(token.value));
}

/**
 * The operators at bracket depth zero of the tokens from `from` up to `to`, without a leading `!`.
 * @param {{ from: number, source: import('./lib/read-source.mjs').Source, to: number }} input
 * @returns {readonly string[]}
 */
function listOperators({ from, source, to }) {
  const { code, partners } = source;
  const operators = [];

  for (let index = from; index < to; index += 1) {
    const value = code[index]?.value ?? '';

    if (value === '::' && code[index + 1]?.value === '<') {
      index += 1;
      let depth = 0;

      for (; index < to; index += 1) {
        depth += ({ '<': 1, '<<': 2, '>': -1, '>>': -2 })[code[index]?.value ?? ''] ?? 0;

        if (depth <= 0) {
          break;
        }
      }
    } else if (BINARY.has(value) || value === 'as' || (AMBIGUOUS.has(value) && endsOperand({ token: code[index - 1] }))) {
      operators.push(value);
    }

    index = Math.max(index, partners.get(index) ?? index);
  }

  return operators;
}

/**
 * Tell whether the condition from `from` up to `to` is one negation: `!` in front of all of it, or one `!=`.
 * @param {{ from: number, source: import('./lib/read-source.mjs').Source, to: number }} input
 * @returns {boolean}
 */
function negatesWhole({ from, source, to }) {
  const operators = listOperators({ from: source.code[from]?.value === '!' ? from + 1 : from, source, to });

  if (source.code[from]?.value === '!') {
    return operators.length === 0;
  }

  return operators.includes('!=') && operators.every((operator) => operator === '!=' || !(COMPARISONS.has(operator) || operator === '&&' || operator === '||')) && operators.filter((operator) => operator === '!=').length === 1;
}

/**
 * The branches and loops of one source that break the clause.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const body = ['for', 'if', 'while'].includes(token.value) ? findBody({ code, from: index + 1, partners }) : index + 1;
    const end = body === -1 ? -1 : (partners.get(body) ?? -1);
    const loop = token.value === 'loop' || token.value === 'while' || (token.value === 'for' && code.slice(index + 1, body).some((found) => found.value === 'in'));

    // An `else if` keeps its place in the chain, so Clippy's `if_not_else` leaves it, and so does this check.
    if (token.value === 'if' && code[index - 1]?.value !== 'else' && end !== -1 && code[index + 1]?.value !== 'let' && code[end + 1]?.value === 'else' && code[end + 2]?.value === '{' && negatesWhole({ from: index + 1, source, to: body })) {
      violations.push({ label: 'this `if` negates its whole condition and has an `else`; swap the two branches', offset: token.start });
    }

    const last = loop && code[body]?.value === '{' ? splitStatements({ open: body, source }).at(-1) : undefined;
    const label = code[index - 1]?.value === ':' && code[index - 2]?.kind === 'lifetime' ? code[index - 2]?.value : undefined;
    const target = last === undefined || code[last.head]?.value !== 'continue' ? undefined : code[last.head + 1];

    if (target !== undefined && (target.kind !== 'lifetime' || target.value === label)) {
      violations.push({ label: `the \`${token.value}\` body ends with \`continue\`, which does nothing; remove it`, offset: code[last?.head ?? 0]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
