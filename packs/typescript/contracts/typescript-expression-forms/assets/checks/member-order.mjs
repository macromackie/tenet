/** Find each enum variant and each member of an interface or object type that sorts before the one above it. */
import { matchBrackets, runCheck } from './lib/index.mjs';

const CLOSING = new Map([['>', 1], ['>>', 2], ['>>>', 3]]);
const JOINERS = new Set(['|', '&', '?', ':', '=>', '.', '=', 'extends', 'keyof', 'typeof', 'readonly', 'infer', 'is', 'in', 'as', '<', '(', '*', '-', '+', 'new', 'unique']);
const MODIFIERS = new Set(['get', 'readonly', 'set']);

/**
 * Split the body between a pair of braces into members. A member ends at `;` or `,`, or at a
 * line break that cannot continue it, all outside brackets and generic arguments.
 * @param {{ close: number, enumeration: boolean, open: number, partners: ReadonlyMap<number, number>, text: string, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {readonly { end: number, start: number }[]}
 */
function splitMembers({ close, enumeration, open, partners, text, tokens }) {
  const members = [];
  let from = open + 1;
  let angles = 0;

  for (let index = open + 1; index < close; index += 1) {
    const token = tokens[index];
    const mate = partners.get(index);

    if (mate !== undefined && mate > index) {
      index = mate;
    } else if (token?.value === '<') {
      angles += 1;
    } else if (CLOSING.has(token?.value ?? '')) {
      angles = Math.max(0, angles - (CLOSING.get(token?.value ?? '') ?? 1));
    } else if (angles === 0 && (token?.value === ';' || token?.value === ',')) {
      members.push({ end: index, start: from });
      from = index + 1;
    }

    const next = tokens[index + 1];
    const previous = tokens[index];
    const lineBreak = next !== undefined && index + 1 < close && text.slice(previous?.end ?? 0, next.start).includes('\n');
    const continues = JOINERS.has(previous?.value ?? '') || JOINERS.has(next?.value ?? '') || next?.value === ';' || next?.value === ',' || (previous?.value === ',' || previous?.value === ';');

    if (!enumeration && angles === 0 && lineBreak && !continues && index >= from) {
      members.push({ end: index + 1, start: from });
      from = index + 1;
    }
  }

  members.push({ end: close, start: from });

  return members.filter((member) => member.end > member.start);
}

/**
 * The name a member declares, or undefined for an index, call or computed member.
 * @param {{ member: { end: number, start: number }, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {{ name: string, offset: number } | undefined}
 */
function readName({ member, tokens }) {
  let at = member.start;

  while (MODIFIERS.has(tokens[at]?.value ?? '') && at + 1 < member.end && ![':', '?', '(', '<'].includes(tokens[at + 1]?.value ?? '')) {
    at += 1;
  }

  const token = tokens[at];

  if (token === undefined || !['identifier', 'number', 'string'].includes(token.kind) || token.value.includes('\\')) {
    return;
  }

  return { name: token.kind === 'string' ? token.value.slice(1, -1) : token.value, offset: token.start };
}

/**
 * The body braces of each enum, interface and object type: an `enum` or `interface` keyword's
 * first brace, and every brace that type stripping erased.
 * @param {{ tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {readonly { enumeration: boolean, open: number }[]}
 */
function listBodies({ tokens }) {
  const bodies = [];

  for (const [index, token] of tokens.entries()) {
    const keyword = token.kind === 'identifier' && (token.value === 'enum' || token.value === 'interface') && tokens[index + 1]?.kind === 'identifier' && tokens[index - 1]?.value !== '.';
    const typeImport = tokens[index - 1]?.value === 'type' && ['import', 'export'].includes(tokens[index - 2]?.value ?? '');

    if (token.value === '{' && token.blank && !typeImport) {
      bodies.push({ enumeration: false, open: index });
    } else if (keyword && token.value === 'enum') {
      bodies.push({ enumeration: true, open: tokens.findIndex((entry, at) => at > index && entry.value === '{') });
    }
  }

  return bodies;
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const partners = matchBrackets({ tokens });
  const violations = [];

  for (const { enumeration, open } of listBodies({ tokens })) {
    const close = partners.get(open);
    let previous;

    if (close === undefined || close < open) {
      continue;
    }

    for (const member of splitMembers({ close, enumeration, open, partners, text: source.text, tokens })) {
      const key = readName({ member, tokens });

      if (key !== undefined && previous !== undefined && previous > key.name) {
        violations.push({ label: `member \`${key.name}\` belongs above \`${previous}\`; declare members in ascending order`, offset: key.offset });
      }

      previous = key?.name;
    }
  }

  return violations;
}

await runCheck({ inspect });
