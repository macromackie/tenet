/** Find each `abstract` class and each class that extends a class declared in the scope. */
import process from 'node:process';
import { listSourceFiles, locateOffset, printFindings, readSource } from './lib/index.mjs';
import { listClasses } from './class-heads.mjs';

/**
 * The names a source imports from a package, which are never the scope's own classes.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<string>}
 */
function listPackageImports({ source }) {
  const { code } = source;
  const names = new Set();

  for (const [index, token] of code.entries()) {
    const isImport = token.value === 'import' && code[index + 1]?.value !== '(' && code[index + 1]?.value !== '.';
    let from = index + 1;

    while (isImport && from < code.length && code[from]?.value !== ';' && !(code[from]?.value === 'from' && code[from + 1]?.kind === 'string')) {
      from += 1;
    }

    const specifier = code[from + 1];

    if (isImport && code[from]?.value === 'from' && specifier !== undefined && !specifier.value.slice(1).startsWith('.')) {
      for (const name of code.slice(index + 1, from)) {
        if (name.kind === 'identifier') {
          names.add(name.value);
        }
      }
    }
  }

  return names;
}

try {
  const scope = process.argv[2] ?? '.';
  const sources = await Promise.all((await listSourceFiles({ scope })).map((file) => readSource({ file, scope })));
  const declared = new Set(sources.flatMap((source) => listClasses({ source }).map((entry) => entry.name)).filter((name) => name !== ''));
  const findings = [];

  for (const source of sources) {
    const imported = listPackageImports({ source });

    for (const head of listClasses({ source })) {
      const keyword = source.code[head.index];
      const before = source.tokens.filter((token) => token.kind !== 'comment' && token.end <= (keyword?.start ?? 0)).at(-1);
      const isAbstract = before?.blank === true && before.value === 'abstract';
      const parts = head.heritage === undefined ? [] : source.code.slice(head.heritage.start, head.heritage.end);
      const base = parts.at(-1);
      const isPath = parts.length > 0 && parts.every((token, at) => (at % 2 === 0 ? token.kind === 'identifier' : token.value === '.'));
      const reports = [];

      if (isAbstract) {
        reports.push({ label: 'a class is not `abstract`; compose functions instead', offset: keyword?.start ?? 0 });
      }

      if (isPath && base !== undefined && declared.has(base.value) && !imported.has(parts[0]?.value ?? '')) {
        reports.push({ label: `${head.name === '' ? 'this class' : `\`${head.name}\``} extends \`${base.value}\`, a class this code declares; compose functions instead`, offset: base.start });
      }

      for (const report of reports) {
        findings.push({ ...locateOffset({ offset: report.offset, text: source.text }), label: report.label, path: source.path });
      }
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
