/** Read the routes of a source: the decorated functions that a FastAPI router or app registers. */
import { findDefinitions, findImports, splitArguments } from './lib/index.mjs';

const METHODS = new Set(['api_route', 'delete', 'get', 'head', 'options', 'patch', 'post', 'put', 'trace']);
const CONSTRUCTORS = new Set(['APIRouter', 'FastAPI']);

/**
 * One route. `arguments` are the parts of the decorator call as `{ from, to }` index ranges into
 * `source.code`, `receiver` is the dotted name the decorator hangs on, and `definition` is the
 * decorated `def`.
 * @typedef {{ readonly arguments: readonly { from: number, to: number }[], readonly definition: import('./lib/find-definitions.mjs').Definition, readonly offset: number, readonly receiver: string }} Route
 */

/**
 * The keyword argument of a call, as the index range of its value, or undefined.
 * @param {{ arguments: readonly { from: number, to: number }[], name: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {{ from: number, to: number } | undefined}
 */
export function readKeyword({ arguments: parts, name, source }) {
  const found = parts.find(({ from }) => source.code[from]?.value === name && source.code[from + 1]?.value === '=');

  return found === undefined ? undefined : { from: found.from + 2, to: found.to };
}

/**
 * The routes of one source. A route is a function decorated with `<name>.<method>(...)` in a
 * file that imports `fastapi`, where the method is an HTTP verb or `api_route`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Route[]}
 */
export function readRoutes({ source }) {
  const imported = findImports({ source }).some((binding) => binding.module === 'fastapi' || binding.module.startsWith('fastapi.'));
  const routes = [];

  if (!imported) {
    return routes;
  }

  for (const definition of findDefinitions({ source })) {
    for (const decorator of definition.decorators) {
      const dot = decorator.name.lastIndexOf('.');

      if (definition.kind === 'def' && decorator.open !== -1 && dot > 0 && METHODS.has(decorator.name.slice(dot + 1))) {
        routes.push({ arguments: splitArguments({ code: source.code, open: decorator.open, partners: source.partners }), definition, offset: source.code[decorator.statement.from]?.start ?? 0, receiver: decorator.name.slice(0, dot) });
      }
    }
  }

  return routes;
}

/**
 * The calls of `FastAPI(...)` and `APIRouter(...)` in a source, with the name each is assigned
 * to (or `''`) and the parts of its arguments.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { arguments: readonly { from: number, to: number }[], target: string }[]}
 */
export function readConstructors({ source }) {
  const { code } = source;
  const found = [];

  code.forEach((token, index) => {
    if (token.kind !== 'name' || !CONSTRUCTORS.has(token.value) || code[index + 1]?.value !== '(') {
      return;
    }

    let start = index;

    while (code[start - 1]?.value === '.' && code[start - 2]?.kind === 'name') {
      start -= 2;
    }

    const isAssigned = code[start - 1]?.value === '=' && code[start - 2]?.kind === 'name';
    const annotated = code[start - 3]?.value === ':';

    found.push({ arguments: splitArguments({ code, open: index + 1, partners: source.partners }), target: isAssigned ? (annotated ? (code[start - 4]?.value ?? '') : (code[start - 2]?.value ?? '')) : '' });
  });

  return found;
}
