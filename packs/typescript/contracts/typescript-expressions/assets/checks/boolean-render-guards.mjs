/** Find each component that returns `null` when one boolean prop decides it. */
import { findFunctions, runCheck, splitStatements } from './lib/index.mjs';

const ONLY_TSX = /\.(?:ts|mts|cts)$/u;
const BOOLEAN_TYPES = new Set(['boolean', 'boolean | undefined']);

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * The boolean members of the object type whose `{` is at `open` in `tokens`, comments left out.
 * @param {{ open: number, tokens: readonly Token[] }} input
 * @returns {ReadonlySet<string>}
 */
function readBooleanMembers({ open, tokens }) {
  const names = new Set();
  let depth = 0;
  let close = open;

  for (let at = open; at < tokens.length; at += 1) {
    depth += ['{', '(', '['].includes(tokens[at].value) ? 1 : ['}', ')', ']'].includes(tokens[at].value) ? -1 : 0;

    if (depth === 0) {
      close = at;
      break;
    }
  }

  let start = open + 1;
  let level = 0;

  for (let at = open + 1; at <= close; at += 1) {
    const value = tokens[at].value;

    level += ['{', '(', '['].includes(value) ? 1 : ['}', ')', ']'].includes(value) ? -1 : 0;

    if (at === close || (level === 0 && (value === ';' || value === ','))) {
      const member = tokens.slice(start, at);
      const colon = member.findIndex((token) => token.value === ':');
      const name = member[0];

      if (colon > 0 && name.kind === 'identifier' && BOOLEAN_TYPES.has(member.slice(colon + 1).map((token) => token.value).join(' '))) {
        names.add(name.value);
      }

      start = at + 1;
    }
  }

  return names;
}

/**
 * The names of the boolean props a parameter declares, found in its type: an inline object type, or
 * an interface or type alias of the same file.
 * @param {{ from: number, tokens: readonly Token[], until: number }} input
 * @returns {ReadonlySet<string>}
 */
function readBooleanProps({ from, tokens, until }) {
  const annotation = tokens.findIndex((token) => token.start >= from && token.end <= until && token.value === ':' && token.blank);

  if (annotation === -1) {
    return new Set();
  }

  const type = tokens[annotation + 1];

  if (type?.value === '{') {
    return readBooleanMembers({ open: annotation + 1, tokens });
  }

  const declared = tokens.findIndex((token, index) => token.value === type?.value && ['interface', 'type'].includes(tokens[index - 1]?.value ?? '') && (tokens[index + 1]?.value === '{' || tokens[index + 1]?.value === '='));
  const open = tokens[declared + 1]?.value === '=' ? declared + 2 : declared + 1;

  return declared !== -1 && tokens[open]?.value === '{' ? readBooleanMembers({ open, tokens }) : new Set();
}

/**
 * The local names the first parameter binds, mapped to prop names, or the name of a whole props object.
 * @param {{ close: number, code: readonly Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {{ locals: ReadonlyMap<string, string>, whole: string | undefined }}
 */
function readBindings({ close, code, open, partners }) {
  const first = code[open === close ? open : open + 1];
  const locals = new Map();

  if (first?.value !== '{') {
    return { locals, whole: first?.kind === 'identifier' ? first.value : undefined };
  }

  const end = partners.get(open + 1) ?? open + 1;
  let at = open + 2;

  while (at < end) {
    const name = code[at];
    const alias = code[at + 1]?.value === ':' ? code[at + 2] : name;

    if (name?.kind === 'identifier' && alias?.kind === 'identifier') {
      locals.set(alias.value, name.value);
    }

    while (at < end && code[at]?.value !== ',') {
      at = ['(', '[', '{'].includes(code[at]?.value ?? '') ? (partners.get(at) ?? at) + 1 : at + 1;
    }

    at += 1;
  }

  return { locals, whole: undefined };
}

/**
 * The prop that an `if` condition tests alone, as `name`, `!name`, `props.name` or `!props.name`.
 * @param {{ condition: readonly string[], locals: ReadonlyMap<string, string>, whole: string | undefined }} input
 * @returns {string | undefined}
 */
function readTestedProp({ condition, locals, whole }) {
  const words = condition[0] === '!' ? condition.slice(1) : condition;

  if (words.length === 1) {
    return locals.get(words[0] ?? '');
  }

  return words.length === 3 && words[0] === whole && words[1] === '.' ? words[2] : undefined;
}

/**
 * The guards of one source that return `null` on one boolean prop.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text, tokens } = source;
  const violations = [];

  for (const found of findFunctions({ source })) {
    const declared = found.name === found.open && code[found.open - 1]?.value === '=' ? code[found.open - 2] : code[found.name];
    const component = declared?.kind === 'identifier' && /^[A-Z]/u.test(declared.value) && found.parameters >= 1 && found.bodyClose !== -1;

    if (!component) {
      continue;
    }

    const { locals, whole } = readBindings({ close: found.close, code, open: found.open, partners });
    const booleans = readBooleanProps({ from: code[found.open].start, tokens, until: code[found.close].end });

    for (const statement of splitStatements({ code, end: found.bodyClose, partners, start: found.body + 1, text })) {
      const [head, paren] = [code[statement.start], code[statement.start + 1]];
      const [branch] = statement.bodies;

      if (head?.value !== 'if' || paren?.value !== '(' || statement.bodies.length !== 1 || branch === undefined) {
        continue;
      }

      const condition = code.slice(statement.start + 2, partners.get(statement.start + 1)).map((token) => token.value);
      const body = code.slice(branch.start, branch.end).map((token) => token.value).filter((value) => value !== ';');
      const prop = readTestedProp({ condition, locals, whole });

      if (prop !== undefined && booleans.has(prop) && body.length === 2 && body[0] === 'return' && body[1] === 'null') {
        violations.push({ label: `the component returns nothing when only the boolean prop \`${prop}\` decides it; let the parent decide whether to render it`, offset: head.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => ONLY_TSX.test(file) });
