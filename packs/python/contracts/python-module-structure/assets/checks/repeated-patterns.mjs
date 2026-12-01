/** Find each `re.compile` pattern of 20 or more characters that two non-test files both write. */
import { findImports, isTestPath, locateOffset, readSources, readStringBody, listSourceFiles, runScopeCheck, splitArguments } from './lib/index.mjs';

const MIN_LENGTH = 20;

/**
 * The compiled patterns of one source: the pattern text, as the regular expression it spells,
 * and where the call starts.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { offset: number, pattern: string }[]}
 */
function readPatterns({ source }) {
  const { code, partners } = source;
  const imports = findImports({ source });
  const modules = new Set(imports.filter((binding) => binding.module === 're' && binding.name === '' && binding.level === 0).map((binding) => binding.bound));
  const functions = new Set(imports.filter((binding) => binding.module === 're' && binding.name === 'compile' && binding.level === 0).map((binding) => binding.bound));
  const found = [];

  for (const [index, token] of code.entries()) {
    const qualified = modules.has(token.value) && code[index + 1]?.value === '.' && code[index + 2]?.value === 'compile' && code[index + 3]?.value === '(';
    const direct = functions.has(token.value) && code[index - 1]?.value !== '.' && code[index + 1]?.value === '(';
    const open = qualified ? index + 3 : index + 1;
    const first = qualified || direct ? splitArguments({ code, open, partners })[0] : undefined;
    let parts = first === undefined ? [] : code.slice(first.from, first.to);

    if (parts[0]?.value === 'pattern' && parts[1]?.value === '=') {
      parts = parts.slice(2);
    }

    if (parts.length > 0 && parts.every((part) => part.kind === 'string' && !(part.prefix ?? '').includes('f') && !(part.prefix ?? '').includes('b'))) {
      const pattern = parts.map((part) => ((part.prefix ?? '').includes('r') ? readStringBody({ token: part }) : readStringBody({ token: part }).replaceAll('\\\\', '\\'))).join('');

      found.push({ offset: token.start, pattern });
    }
  }

  return found;
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const files = (await listSourceFiles({ scope })).filter((file) => !isTestPath({ file }));
    const uses = [];

    for (const source of await readSources({ files, scope })) {
      const file = source.path;

      for (const { offset, pattern } of readPatterns({ source })) {
        if (pattern.length >= MIN_LENGTH) {
          uses.push({ file, pattern, ...locateOffset({ offset, text: source.text }) });
        }
      }
    }

    return uses
      .filter((use) => uses.find((other) => other.pattern === use.pattern)?.file !== use.file)
      .map((use) => ({
        column: use.column,
        label: `this pattern is also compiled in \`${uses.find((other) => other.pattern === use.pattern)?.file}\`; declare it once and import it`,
        line: use.line,
        path: use.file,
      }));
  },
});
