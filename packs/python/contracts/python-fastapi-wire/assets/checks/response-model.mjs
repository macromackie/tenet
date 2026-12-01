/** Find each FastAPI route that declares no response model through its return annotation or `response_model`. */
import { runCheck } from './lib/index.mjs';
import { readKeyword, readRoutes } from './read-routes.mjs';

/**
 * Tell whether the route's status code is 204, which has no body.
 * @param {{ route: import('./read-routes.mjs').Route, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function hasNoBody({ route, source }) {
  const status = readKeyword({ arguments: route.arguments, name: 'status_code', source });

  return status !== undefined && source.code.slice(status.from, status.to).some((token) => token.value === '204' || token.value.includes('204') || token.value.includes('NO_CONTENT'));
}

/**
 * The routes of one source that declare no response model.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const route of readRoutes({ source })) {
    const { definition } = route;
    const close = partners.get(definition.open) ?? definition.open;
    const returned = code[close + 1]?.value === '->' ? code.slice(close + 2, definition.statement.to) : [];
    const model = readKeyword({ arguments: route.arguments, name: 'response_model', source });
    const isNone = (/** @type {readonly import('./lib/tokenize-source.mjs').Token[]} */ tokens) => tokens.length === 1 && tokens[0]?.value === 'None';
    const declared = model === undefined ? returned.length > 0 && !isNone(returned) : !isNone(code.slice(model.from, model.to));

    if (!declared && !hasNoBody({ route, source })) {
      violations.push({ label: `the route \`${code[definition.name]?.value}\` declares no response model; annotate its return type or pass \`response_model=\``, offset: route.offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
