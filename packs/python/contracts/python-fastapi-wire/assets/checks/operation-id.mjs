/** Find each FastAPI route with no stable operation ID: no `operation_id` and no `generate_unique_id_function` that reaches it. */
import { listSourceFiles, locateOffset, readSources, runScopeCheck, splitArguments } from './lib/index.mjs';
import { readConstructors, readKeyword, readRoutes } from './read-routes.mjs';

/**
 * The scope's routes that have no stable operation ID.
 * @param {{ scope: string }} input
 */
async function inspect({ scope }) {
  const sources = (await readSources({ files: await listSourceFiles({ scope }), scope })).map((source) => ({ file: source.path, source }));

  const hasFunction = (/** @type {{ arguments: readonly { from: number, to: number }[] }} */ { arguments: parts }, /** @type {import('./lib/read-source.mjs').Source} */ source) => readKeyword({ arguments: parts, name: 'generate_unique_id_function', source }) !== undefined;
  const includes = sources.some(({ source }) => source.code.some((token, index) => token.value === 'include_router' && source.code[index + 1]?.value === '(' && hasFunction({ arguments: readIncludeArguments({ index: index + 1, source }) }, source)));
  const app = sources.some(({ source }) => readConstructors({ source }).some((constructor) => hasFunction(constructor, source)));
  const findings = [];

  for (const { file, source } of sources) {
    const constructors = readConstructors({ source });
    const assigned = new Set(constructors.map((constructor) => constructor.target).filter((target) => target !== ''));

    for (const route of readRoutes({ source })) {
      const id = readKeyword({ arguments: route.arguments, name: 'operation_id', source });
      const own = constructors.some((constructor) => constructor.target === route.receiver && hasFunction(constructor, source));
      const reached = assigned.has(route.receiver) ? own || app || includes : app || includes;

      if (id === undefined && !reached) {
        findings.push({ ...locateOffset({ offset: route.offset, text: source.text }), label: `the route \`${source.code[route.definition.name]?.value}\` has no stable operation ID; pass \`operation_id=\` or set \`generate_unique_id_function\``, path: file });
      }
    }
  }

  return findings;
}

/**
 * The argument parts of the call that opens at `index`.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { from: number, to: number }[]}
 */
function readIncludeArguments({ index, source }) {
  return splitArguments({ code: source.code, open: index, partners: source.partners });
}

await runScopeCheck({ inspect });
