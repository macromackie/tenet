/** Find each import of a package that the nearest `package.json` does not declare. */
import process from 'node:process';
import { listSourceFiles, locateOffset, printFindings, readSource } from './lib/index.mjs';
import { findPackage, isAlias, isBuiltinOrScheme, listAliases, listPackages, readPackageName, resolveSpecifier } from './package-graph.mjs';
import { readReferences } from './read-imports.mjs';

const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies', 'peerDependencies'];

/**
 * The package names a manifest declares, plus its own name and the `@types` twin of each.
 * @param {{ json: Record<string, unknown> }} input
 * @returns {ReadonlySet<string>}
 */
function listDeclared({ json }) {
  const names = SECTIONS.flatMap((section) => Object.keys(/** @type {Record<string, unknown> | undefined} */ (json[section]) ?? {}));
  const own = typeof json.name === 'string' ? [json.name] : [];

  return new Set([...names, ...own]);
}

/**
 * Tell whether the declared names cover a package: by name, or by its `@types` package.
 * @param {{ declared: ReadonlySet<string>, name: string }} input
 * @returns {boolean}
 */
function isCovered({ declared, name }) {
  const twin = name.startsWith('@') ? `@types/${name.slice(1).replace('/', '__')}` : `@types/${name}`;

  return declared.has(name) || declared.has(twin);
}

try {
  const scope = process.argv[2] ?? '.';
  const [files, packages, aliases] = await Promise.all([listSourceFiles({ scope }), listPackages({ scope }), listAliases({ scope })]);
  const known = new Set(files);
  const findings = [];

  for (const file of files) {
    const owner = findPackage({ file, packages });

    if (owner === undefined) {
      continue;
    }

    const declared = listDeclared({ json: owner.json });
    const source = await readSource({ file, scope });

    for (const reference of readReferences({ source })) {
      const { specifier } = reference;
      const bare = !specifier.startsWith('.') && !specifier.startsWith('/') && !isBuiltinOrScheme({ specifier }) && !isAlias({ aliases, from: file, specifier });
      const name = readPackageName({ specifier });

      if (bare && !isCovered({ declared, name }) && resolveSpecifier({ aliases, files: known, from: file, specifier }) === undefined) {
        const manifest = owner.dir === '' ? 'package.json' : `${owner.dir}/package.json`;

        findings.push({ ...locateOffset({ offset: reference.offset, text: source.text }), label: `\`${name}\` is imported but not declared in ${manifest}; add it to \`dependencies\` or \`devDependencies\``, path: file });
      }
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
