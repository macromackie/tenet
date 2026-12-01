/** Find each assignment to a parameter or its properties, and each mutating method call on a parameter's value. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { readBindingNames } from './declarators.mjs';

const ASSIGNMENTS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=', '++', '--']);
const ARRAY_MUTATORS = new Set(['push', 'splice']);
const COLLECTION_MUTATORS = new Set(['add', 'delete', 'set']);

/**
 * The index of the first token after the member path that starts at `start`: `.name`, `?.name`
 * and `[...]` steps. `last` is the name of the final dotted step.
 * @param {{ source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {{ end: number, last: string }}
 */
function readPath({ source, start }) {
  const { code, partners } = source;
  let at = start;
  let last = '';

  while (at < code.length) {
    const value = code[at]?.value;

    if ((value === '.' || value === '?.') && code[at + 1]?.kind === 'identifier') {
      last = code[at + 1]?.value ?? '';
      at += 2;
    } else if (value === '[' && partners.has(at)) {
      last = '';
      at = (partners.get(at) ?? at) + 1;
    } else {
      break;
    }
  }

  return { end: at, last };
}

/**
 * The parameter names of one function.
 * @param {{ found: import('./lib/find-functions.mjs').FoundFunction, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly string[]}
 */
function readParameterNames({ found, source }) {
  const { code, partners } = source;

  if (found.open === found.close) {
    return [code[found.open]?.value ?? ''];
  }

  const names = [];
  let at = found.open + 1;

  while (at < found.close) {
    let stop = at;

    while (stop < found.close && code[stop]?.value !== ',') {
      const mate = partners.get(stop);

      stop = mate !== undefined && mate > stop ? mate + 1 : stop + 1;
    }

    const start = code[at]?.value === '...' ? at + 1 : at;
    const end = code[start]?.value === '[' || code[start]?.value === '{' ? (partners.get(start) ?? start) + 1 : start + 1;

    names.push(...readBindingNames({ end, source, start }).map((index) => code[index]?.value ?? ''));
    at = stop + 1;
  }

  return names;
}

/**
 * The parameter mutations in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const functions = findFunctions({ source }).map((found) => ({ found, names: readParameterNames({ found, source }) }));
  const violations = [];
  const seen = new Set();

  for (const { found, names } of functions) {
    for (let index = found.body; index < found.end; index += 1) {
      const token = code[index];
      const previous = code[index - 1]?.value ?? '';
      const owner = names.find((name) => name === token?.value);
      const shadowed = owner !== undefined && functions.some((other) => other.found !== found && other.found.open >= found.body && other.found.end <= found.end && index >= other.found.open && index < other.found.end && other.names.includes(owner));
      const declared = owner !== undefined && code.slice(found.body, found.end).some((entry, at) => ['const', 'let', 'var'].includes(code[found.body + at - 1]?.value ?? '') && entry.value === owner);

      if (token?.kind !== 'identifier' || owner === undefined || shadowed || declared || ['.', '?.'].includes(previous) || seen.has(index)) {
        continue;
      }

      const { end, last } = readPath({ source, start: index + 1 });
      const isWrite = ASSIGNMENTS.has(code[end]?.value ?? '') || ['++', '--'].includes(previous);
      const isCall = end > index + 1 && code[end]?.value === '(' && code[end - 1]?.kind === 'identifier';
      const isArrayCall = isCall && ARRAY_MUTATORS.has(last);
      const isDirect = end === index + 3 && code[index + 1]?.value === '.' && previous !== 'await';
      const isMutation = isArrayCall || (isCall && isDirect && COLLECTION_MUTATORS.has(last));

      if (isWrite || isMutation) {
        seen.add(index);
        violations.push({
          label: isWrite ? `parameter \`${owner}\` is assigned to; return a new value instead` : `\`${last}\` changes parameter \`${owner}\`; copy it first and return the copy`,
          offset: token.start,
        });
      }
    }
  }

  return violations.toSorted((left, right) => left.offset - right.offset);
}

await runCheck({ inspect });
