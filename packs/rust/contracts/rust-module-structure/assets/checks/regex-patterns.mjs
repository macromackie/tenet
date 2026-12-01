/** Find each pattern of 20 or more characters that `Regex::new` receives in more than one non-test file. */
import { findItems, findTestSpans, isInSpans, locateOffset, readSources, readTestFiles, listSourceFiles, runScopeCheck } from './lib/index.mjs';

const MIN_LENGTH = 20;
const BUILDERS = new Set(['Regex', 'RegexBuilder']);
const ESCAPES = new Map([['n', '\n'], ['r', '\r'], ['t', '\t'], ['0', '\0'], ['\\', '\\'], ['"', '"'], ["'", "'"]]);
const STRING = /^(?<prefix>[bcr]*)(?<hashes>#*)"(?<body>.*)"\k<hashes>$/su;

/**
 * The text a string literal holds, with its escapes resolved unless it is raw.
 * @param {{ literal: string }} input
 * @returns {string}
 */
function readPattern({ literal }) {
  const { body, prefix } = STRING.exec(literal)?.groups ?? { body: literal, prefix: '' };

  if (prefix.includes('r')) {
    return body;
  }

  return body
    .replaceAll(/\\\r?\n\s*/gu, '')
    .replaceAll(/\\(?:x(?<hex>[\da-fA-F]{2})|u\{(?<code>[\da-fA-F_]+)\}|(?<plain>.))/gsu, (whole, hex, code, plain) => {
      if (hex !== undefined || code !== undefined) {
        return String.fromCodePoint(Number.parseInt(hex ?? code.replaceAll('_', ''), 16));
      }

      return ESCAPES.get(plain) ?? whole;
    });
}

/**
 * The long patterns of every non-test file, grouped by pattern, with the files that hold them.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const isTestFile = await readTestFiles({ scope });
  const found = new Map();

  for (const source of await readSources({ files: await listSourceFiles({ scope, skip: isTestFile }), scope })) {
    const file = source.path;
    const spans = findTestSpans({ items: findItems({ source }) });
    const { code } = source;

    for (const [index, token] of code.entries()) {
      const call = BUILDERS.has(token.value) && code[index + 1]?.value === '::' && code[index + 2]?.value === 'new' && code[index + 3]?.value === '(';
      const literal = code[index + 4];

      if (call && literal?.kind === 'string' && code[index + 5]?.value === ')' && !isInSpans({ index, spans })) {
        const pattern = readPattern({ literal: literal.value });

        if ([...pattern].length >= MIN_LENGTH) {
          found.set(pattern, [...(found.get(pattern) ?? []), { file, offset: literal.start, text: source.text }]);
        }
      }
    }
  }

  const findings = [];

  for (const [pattern, places] of found) {
    const first = places[0]?.file;

    for (const place of places.filter((found) => found.file !== first)) {
      const label = `the pattern ${JSON.stringify(pattern)} is also built in ${first}; declare it once and import it`;

      findings.push({ ...locateOffset({ offset: place.offset, text: place.text }), label, path: place.file });
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
