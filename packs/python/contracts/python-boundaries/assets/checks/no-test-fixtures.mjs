/** Find non-test imports of test modules/fixtures and build configurations that ship test folders in wheels. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { findImports, isTestPath, listFiles, locateOffset, readSources, runScopeCheck } from './lib/index.mjs';
import { readToml } from './read-toml.mjs';

const TEST_IMPORT_ROOTS = new Set(['conftest', 'test', 'tests']);
const TEST_SEGMENT = /^(?:conftest|test|tests|test_fixtures)$/u;
const BUILD_KEYS = new Set([
  'tool.flit.module.name',
  'tool.hatch.build.targets.sdist.force-include',
  'tool.hatch.build.targets.sdist.packages',
  'tool.hatch.build.targets.wheel.force-include',
  'tool.hatch.build.targets.wheel.include',
  'tool.hatch.build.targets.wheel.only-include',
  'tool.hatch.build.targets.wheel.packages',
  'tool.maturin.python-source',
  'tool.poetry.packages',
  'tool.setuptools.packages',
  'tool.setuptools.packages.find.include',
]);

/**
 * Tell whether a build path string (such as `"tests/fixtures"` or `"tests/*"`) points to a test folder.
 * @param {{ value: string }} input
 * @returns {boolean}
 */
function targetsTests({ value }) {
  const parts = value.replaceAll('\\', '/').split('/').filter((part) => part !== '' && part !== '.' && part !== '*');

  return parts.some((part) => TEST_SEGMENT.test(part));
}

/**
 * Collect string leaf values and their lines from a TOML node (string or array).
 * @param {{ node: import('./read-toml.mjs').TomlNode }} input
 * @returns {readonly { line: number, value: string }[]}
 */
function readStringLeaves({ node }) {
  if (node.type === 'string') {
    return [{ line: node.line, value: node.value }];
  }

  if (node.type === 'array') {
    return node.items.flatMap((item) => readStringLeaves({ node: item }));
  }

  return [];
}

/**
 * Check whether an import binding in production code imports a test module or fixture module.
 * @param {{ binding: import('./lib/find-imports.mjs').ImportBinding }} input
 * @returns {boolean}
 */
function importsTestModule({ binding }) {
  const segments = [
    ...binding.module.split('.').filter((part) => part !== ''),
    ...(binding.name !== '' && binding.name !== '*' ? binding.name.split('.') : []),
  ];

  if (segments.length === 0) {
    return false;
  }

  if (binding.level === 0 && TEST_IMPORT_ROOTS.has(segments[0] ?? '')) {
    return true;
  }

  return binding.module.split('.').some((segment) => TEST_SEGMENT.test(segment));
}

/**
 * Inspect production `.py` files and `pyproject.toml` manifests for test fixture leakage.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const [pyFiles, manifests] = await Promise.all([
    listFiles({ match: (file) => file.endsWith('.py') && !isTestPath({ file }), scope }),
    listFiles({ match: (file) => file === 'pyproject.toml' || file.endsWith('/pyproject.toml'), scope }),
  ]);
  const sources = await readSources({ files: pyFiles, scope });
  const findings = [];

  for (const source of sources) {
    for (const binding of findImports({ source })) {
      if (importsTestModule({ binding })) {
        findings.push({
          ...locateOffset({ offset: binding.offset, text: source.text }),
          label: `production code imports test module \`${binding.module || binding.name}\`; keep test fixtures out of production code`,
          path: source.path,
        });
      }
    }
  }

  for (const manifest of manifests) {
    const text = await readFile(path.join(scope, manifest), 'utf-8');
    const toml = readToml({ text });

    for (const entry of toml.entries) {
      const joined = entry.path.join('.');
      const isBuildTarget =
        BUILD_KEYS.has(joined) ||
        joined.startsWith('tool.hatch.build.targets.wheel.force-include.') ||
        (joined.startsWith('tool.poetry.packages.') && ['from', 'include'].includes(entry.path.at(-1) ?? ''));

      if (!isBuildTarget) {
        continue;
      }

      for (const leaf of readStringLeaves({ node: entry.node })) {
        if (targetsTests({ value: leaf.value })) {
          findings.push({
            column: 1,
            label: `build configuration includes test path \`${leaf.value}\`; exclude test fixtures from packaged builds`,
            line: leaf.line || entry.line,
            path: manifest,
          });
        }
      }
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
