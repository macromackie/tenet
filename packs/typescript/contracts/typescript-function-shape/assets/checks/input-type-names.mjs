/** Find each destructured argument whose type is not named for its function plus `Input`, or its component plus `Props`. */
import { JSX_KINDS, findFunctions, readFunctionName, runCheck } from './lib/index.mjs';

const NAMED_TYPE = /^\s*\??\s*:\s*(?:[$_A-Za-z][$\w]*\s*\.\s*)*(?<type>[$_A-Za-z][$\w]*)\s*(?:<[^]*>)?\s*$/u;
const ANNOTATED = /^\s*\??\s*:/u;

/**
 * The type name a function's one destructured argument should have. A private method's `#` is not
 * part of its name.
 * @param {{ found: import('./lib/find-functions.mjs').FoundFunction, name: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {string}
 */
function readExpected({ found, name, source }) {
  const bare = name.replace(/^#/u, '');
  const pascal = `${bare.charAt(0).toUpperCase()}${bare.slice(1)}`;
  const markup = source.code.slice(found.body, found.end).some((token) => JSX_KINDS.has(token.kind));
  const isComponent = source.path.endsWith('.tsx') && /^[A-Z]/u.test(name) && markup;

  return `${pascal}${isComponent ? 'Props' : 'Input'}`;
}

/**
 * The destructured arguments in one source whose type has another name, or no name.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const violations = [];

  for (const found of findFunctions({ source })) {
    const pattern = found.open + 1;
    const patternClose = partners.get(pattern) ?? pattern;
    const single = found.parameters === 1 && found.open !== found.close && code[pattern]?.value === '{';
    const name = readFunctionName({ code, found })?.token.value ?? 'constructor';
    const annotation = text.slice(code[patternClose]?.end, code[patternClose + 1]?.start);

    if (!single || name === 'constructor' || !ANNOTATED.test(annotation)) {
      continue;
    }

    const expected = readExpected({ found, name, source });
    const type = NAMED_TYPE.exec(annotation)?.groups?.type;

    if (type !== expected) {
      violations.push({ label: `the argument type of \`${name}\` is ${type === undefined ? 'not named' : `\`${type}\``}; name it \`${expected}\``, offset: code[pattern]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
