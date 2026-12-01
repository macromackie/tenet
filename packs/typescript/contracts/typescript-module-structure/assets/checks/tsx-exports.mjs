/** Find each export of a `.tsx` file that is not a component, a props type or a name a framework requires. */
import { runCheck } from './lib/index.mjs';

const FRAMEWORK = new Set([
  'action', 'clientAction', 'clientLoader', 'config', 'default', 'dynamic', 'dynamicParams', 'fetchCache', 'generateImageMetadata',
  'generateMetadata', 'generateSitemaps', 'generateStaticParams', 'generateViewport', 'handle', 'headers', 'links', 'loader',
  'maxDuration', 'meta', 'metadata', 'preferredRegion', 'revalidate', 'runtime', 'shouldRevalidate', 'viewport',
]);
const COMPONENT = /^[A-Z][A-Za-z0-9]*$/u;
const PROPS_TYPE = /^[A-Z][A-Za-z0-9]*Props$/u;
const VALUE_LITERALS = new Set(['false', 'null', 'true']);
const DECLARERS = new Set(['class', 'enum', 'function', 'namespace']);

/**
 * Tell whether an exported value is a component or a framework name. A constant of a PascalCase
 * name that starts with a plain literal is a value, not a component.
 * @param {{ initializer: import('./lib/tokenize-source.mjs').Token | undefined, name: string }} input
 * @returns {boolean}
 */
function isAllowedValue({ initializer, name }) {
  const literal = initializer !== undefined && (['number', 'string', 'template'].includes(initializer.kind) || VALUE_LITERALS.has(initializer.value) || initializer.value === '[');

  return FRAMEWORK.has(name) || (COMPONENT.test(name) && !literal);
}

/**
 * The exports of one `.tsx` source that are not components, props types or framework names.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];
  const reject = ({ name, token }) => violations.push({ label: `\`${name}\` is exported from a \`.tsx\` file but is not a component or a props type; move it to a \`.ts\` module`, offset: token.start });

  for (const [index, token] of tokens.entries()) {
    if (token.value !== 'export' || token.kind !== 'identifier' || tokens[index - 1]?.value === '.') {
      continue;
    }

    let at = index + 1;

    at += tokens[at]?.value === 'declare' || tokens[at]?.value === 'abstract' ? 1 : 0;

    const head = tokens[at];
    const typeOnly = head?.value === 'type' && tokens[at + 1]?.value === '{';

    if (head?.value === '{' || typeOnly) {
      let cursor = typeOnly ? at + 2 : at + 1;

      while (tokens[cursor] !== undefined && tokens[cursor].value !== '}') {
        const entry = [];

        while (tokens[cursor] !== undefined && ![',', '}'].includes(tokens[cursor].value)) {
          entry.push(tokens[cursor]);
          cursor += 1;
        }

        const entryTypeOnly = typeOnly || (entry[0]?.value === 'type' && entry.length > 1 && entry[1]?.value !== 'as');
        const named = entry.at(-1);
        const allowed = entryTypeOnly ? PROPS_TYPE.test(named?.value ?? '') : isAllowedValue({ initializer: undefined, name: named?.value ?? '' });

        if (named !== undefined && !allowed) {
          reject({ name: named.value, token: named });
        }

        cursor += tokens[cursor]?.value === ',' ? 1 : 0;
      }
    } else if (head?.value === 'type' || head?.value === 'interface') {
      const name = tokens[at + 1];

      if (name?.kind === 'identifier' && !PROPS_TYPE.test(name.value)) {
        reject({ name: name.value, token: name });
      }
    } else if (['const', 'let', 'var'].includes(head?.value ?? '')) {
      const name = tokens[at + 1];
      const initializer = tokens[tokens.findIndex((entry, cursor) => cursor > at && entry.value === '=') + 1];

      if (name?.kind === 'identifier' && !isAllowedValue({ initializer, name: name.value })) {
        reject({ name: name.value, token: name });
      }
    } else if (head?.value === 'async' || DECLARERS.has(head?.value ?? '')) {
      const name = tokens[at + (head?.value === 'async' ? 2 : 1)];

      if (name?.kind === 'identifier' && !isAllowedValue({ initializer: undefined, name: name.value })) {
        reject({ name: name.value, token: name });
      }
    }
  }

  return violations;
}

await runCheck({ inspect: (input) => inspect(input), skip: (file) => !file.endsWith('.tsx') });
