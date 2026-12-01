/** Find each named export that no other source file imports and that the package `exports` map does not list. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { listFiles, listSourceFiles, locateOffset, printFindings, readSource } from './lib/index.mjs';
import { readEntryPoints } from './entry-points.mjs';
import { findPackage, isAlias, listAliases, listPackages, resolveSpecifier } from './package-graph.mjs';
import { readExports, readReferences } from './read-imports.mjs';
import { isNamedByPath, listWords } from './read-words.mjs';

const SCRIPT_FILE = /\.(?:[cm]?js|jsx)$/u;
const TEXT_FILE = /^(?:\..*rc(?:\..+)?|.+\.(?:jsonc?|ya?ml|toml|sh|bzl|bazel|mdx?))$/u;

const EXEMPT_FILE = /(?:\.(?:config|stories|test|spec)\.[cm]?tsx?$)|(?:^|\/)tests?\/|(?:^|\/)(?:page|layout|route|loading|error|not-found|template|default|middleware|instrumentation|global-error|sitemap|robots|manifest)\.[cm]?tsx?$/u;

try {
  const scope = process.argv[2] ?? '.';
  const [files, scripts, texts, packages, aliases] = await Promise.all([listSourceFiles({ scope }), listFiles({ match: SCRIPT_FILE, scope }), listFiles({ match: TEXT_FILE, scope, skip: (file) => file.endsWith('lock.json') }), listPackages({ scope }), listAliases({ scope })]);
  const known = new Set(files);
  const words = new Set();
  const used = new Map();
  const anyName = new Set();
  const sources = new Map();
  const imported = new Set();
  const links = new Map();
  let everything = false;

  /**
   * The first name of the set of names that re-exports join, such as `index.ts` re-exporting `read` from `read.ts`.
   * @param {string} key A file and a name, joined by a null character.
   * @returns {string}
   */
  function findRoot(key) {
    const parent = links.get(key) ?? key;

    return parent === key ? key : findRoot(parent);
  }

  for (const file of [...files, ...scripts]) {
    const source = await readSource({ file, scope });

    if (known.has(file)) {
      sources.set(file, source);
    }

    const tokens = source.tokens.filter((entry) => entry.kind !== 'comment');

    for (const [index, token] of tokens.entries()) {
      const before = tokens[index - 1]?.value ?? '';
      const named = before === 'from' || before === 'import' || (before === '(' && ['import', 'require'].includes(tokens[index - 2]?.value ?? ''));

      if (token.kind === 'string' && !named) {
        listWords({ text: token.value.slice(1, -1) }).forEach((word) => words.add(word));
      }
    }

    for (const reference of readReferences({ source })) {
      const target = resolveSpecifier({ aliases, files: known, from: file, specifier: reference.specifier });
      const names = reference.names === 'all' ? 'all' : reference.names.map((listed) => listed.name);

      if (target !== undefined && target !== file) {
        used.set(target, names === 'all' || used.get(target) === 'all' ? 'all' : [...(used.get(target) ?? []), ...names]);

        for (const listed of reference.names === 'all' ? [] : reference.names) {
          if (reference.exported) {
            links.set(findRoot(`${file}\0${listed.alias}`), findRoot(`${target}\0${listed.name}`));
          } else {
            imported.add(`${target}\0${listed.name}`);
          }
        }
      } else if (target === undefined && !reference.specifier.startsWith('.')) {
        everything ||= names === 'all' && isAlias({ aliases, from: file, specifier: reference.specifier });

        for (const name of names === 'all' ? [] : names) {
          anyName.add(name);
        }
      }
    }
  }

  for (const file of texts) {
    listWords({ text: await readFile(path.join(scope, file), 'utf-8') }).forEach((word) => words.add(word));
  }

  const reached = new Set([...imported].map(findRoot));
  const findings = [];

  for (const [file, source] of sources) {
    const owner = findPackage({ file, packages });
    const isEntry = owner === undefined ? () => false : readEntryPoints({ dir: owner.dir, json: owner.json });
    const stem = file.slice(0, file.length - path.posix.extname(file).length);

    if (everything || EXEMPT_FILE.test(file) || used.get(file) === 'all' || isEntry({ stem }) || isNamedByPath({ stem, words })) {
      continue;
    }

    for (const exported of readExports({ source })) {
      const isReached = reached.has(findRoot(`${file}\0${exported.name}`));

      if (!(used.get(file) ?? []).includes(exported.name) && !anyName.has(exported.name) && !isReached) {
        findings.push({ ...locateOffset({ offset: exported.offset, text: source.text }), label: `\`${exported.name}\` is exported but no other file imports it and no \`exports\` entry lists it; remove the \`export\` or the code`, path: file });
      }
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
