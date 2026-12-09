/** Find each third-party package imported by a Python package that is not declared in its own `pyproject.toml`. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { findImports, listSourceFiles, locateOffset, readSources, runScopeCheck, walkFiles } from './lib/index.mjs';
import { listProvidedModules, normalizeName, STDLIB } from './python-packages.mjs';
import { readToml } from './read-toml.mjs';

/**
 * Extract the distribution name from a PEP 508 requirement string such as `"PyYAML[extra]>=6"`.
 * @param {{ spec: string }} input
 * @returns {string | undefined}
 */
function readDistributionName({ spec }) {
  const match = /^\s*([A-Za-z0-9][A-Za-z0-9._-]*)/u.exec(spec);

  return match?.[1];
}

/**
 * Extract every declared module name (normalized) and the package's own name from a `pyproject.toml`.
 * @param {{ dir: string, text: string }} input
 * @returns {{ declared: ReadonlySet<string>, dir: string, manifestPath: string }}
 */
function parseManifest({ dir, text }) {
  const toml = readToml({ text });
  const declared = new Set();

  const addSpec = (spec) => {
    const dist = readDistributionName({ spec });

    if (dist !== undefined) {
      for (const mod of listProvidedModules({ distribution: dist })) {
        declared.add(mod);
      }
    }
  };

  for (const entry of toml.entries) {
    const joined = entry.path.join('.');

    if (joined === 'project.name' && entry.node.type === 'string') {
      declared.add(normalizeName({ name: entry.node.value }));
    } else if (
      (joined === 'project.dependencies' ||
        joined.startsWith('project.optional-dependencies.') ||
        joined.startsWith('dependency-groups.') ||
        joined === 'tool.uv.dev-dependencies' ||
        joined.startsWith('tool.pdm.dev-dependencies.') ||
        (joined.startsWith('tool.hatch.envs.') && joined.endsWith('.dependencies'))) &&
      entry.node.type === 'array'
    ) {
      for (const item of entry.node.items) {
        if (item.type === 'string') {
          addSpec(item.value);
        }
      }
    } else if (
      (entry.path[0] === 'tool' && entry.path[1] === 'poetry' && entry.path[2] === 'dependencies' && entry.path.length === 4) ||
      (entry.path[0] === 'tool' && entry.path[1] === 'poetry' && entry.path[2] === 'dev-dependencies' && entry.path.length === 4) ||
      (entry.path[0] === 'tool' && entry.path[1] === 'poetry' && entry.path[2] === 'group' && entry.path[4] === 'dependencies' && entry.path.length === 6)
    ) {
      addSpec(entry.path.at(-1) ?? '');
    }
  }

  return { declared, dir, manifestPath: dir === '' ? 'pyproject.toml' : `${dir}/pyproject.toml` };
}

/**
 * Find the nearest owning package manifest for `file`.
 * @param {{ file: string, manifests: readonly { declared: ReadonlySet<string>, dir: string, manifestPath: string }[] }} input
 */
function findOwner({ file, manifests }) {
  return manifests
    .filter((entry) => entry.dir === '' || file.startsWith(`${entry.dir}/`))
    .toSorted((left, right) => right.dir.length - left.dir.length)[0];
}

/**
 * Local top-level module names defined inside one package folder (root, `src/`, or tests).
 * @param {{ allPy: readonly string[], dir: string }} input
 * @returns {ReadonlySet<string>}
 */
function collectLocalModules({ allPy, dir }) {
  const local = new Set(['conftest', 'test', 'tests']);
  const prefix = dir === '' ? '' : `${dir}/`;

  for (const file of allPy) {
    if (prefix !== '' && !file.startsWith(prefix)) {
      continue;
    }

    const rel = file.slice(prefix.length);
    const parts = rel.split('/');
    const first = parts[0] ?? '';

    if (first === 'src' && parts[1] !== undefined) {
      local.add(normalizeName({ name: parts[1].replace(/\.py$/u, '') }));
    } else if (first !== '') {
      local.add(normalizeName({ name: first.replace(/\.py$/u, '') }));
    }
  }

  return local;
}

/**
 * Inspect governed Python source files for imports of undeclared third-party packages.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const [governedPy, allPy, manifestFiles] = await Promise.all([
    listSourceFiles({ scope }),
    walkFiles({ match: (file) => file.endsWith('.py'), scope }),
    walkFiles({ match: (file) => file === 'pyproject.toml' || file.endsWith('/pyproject.toml'), scope }),
  ]);

  if (manifestFiles.length === 0) {
    return [];
  }

  const manifests = await Promise.all(
    manifestFiles.map(async (manifest) => {
      const dir = path.posix.dirname(manifest) === '.' ? '' : path.posix.dirname(manifest);
      const text = await readFile(path.join(scope, manifest), 'utf-8');

      return parseManifest({ dir, text });
    }),
  );

  const localsByDir = new Map(manifests.map((entry) => [entry.dir, collectLocalModules({ allPy, dir: entry.dir })]));
  const sources = await readSources({ files: governedPy, scope });
  const findings = [];

  for (const source of sources) {
    const owner = findOwner({ file: source.path, manifests });

    if (owner === undefined) {
      continue;
    }

    const local = localsByDir.get(owner.dir) ?? new Set();
    const fileDir = path.posix.dirname(source.path);
    const siblings = new Set(
      allPy
        .filter((file) => path.posix.dirname(file) === fileDir)
        .map((file) => normalizeName({ name: path.posix.basename(file, '.py') })),
    );

    for (const binding of findImports({ source })) {
      if (binding.level > 0 || binding.module === '') {
        continue;
      }

      const root = binding.module.split('.')[0] ?? '';
      const normalized = normalizeName({ name: root });

      if (STDLIB.has(root) || STDLIB.has(normalized) || local.has(normalized) || siblings.has(normalized) || owner.declared.has(normalized)) {
        continue;
      }

      findings.push({
        ...locateOffset({ offset: binding.offset, text: source.text }),
        label: `\`${root}\` is imported but not declared in ${owner.manifestPath}; add it to \`pyproject.toml\``,
        path: source.path,
      });
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
