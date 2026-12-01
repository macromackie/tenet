/** Find each ruff configuration that does not select `ALL`, and each `ignore` entry without a reason comment. */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { listSourceFiles, runScopeCheck, skipUnreadable, walkFiles } from './lib/index.mjs';
import { findEntries, readToml } from './read-toml.mjs';

/**
 * The values of a ruff key in a configuration that sits under `prefix`: `lint.<key>` or `<key>`.
 * @param {{ key: string, prefix: string, toml: import('./read-toml.mjs').Toml }} input
 * @returns {readonly import('./read-toml.mjs').TomlEntry[]}
 */
function findRuffKey({ key, prefix, toml }) {
  return [...findEntries({ path: `${prefix}lint.${key}`, toml }), ...findEntries({ path: `${prefix}${key}`, toml })];
}

/**
 * The findings of one ruff configuration.
 * @param {{ file: string, prefix: string, toml: import('./read-toml.mjs').Toml }} input
 * @returns {readonly import('./lib/run-check.mjs').Finding[]}
 */
function inspectConfig({ file, prefix, toml }) {
  const findings = [];
  const selects = findRuffKey({ key: 'select', prefix, toml });
  const extended = findEntries({ path: `${prefix}extend`, toml }).length > 0;
  const selectsAll = selects.some((entry) => entry.node.items.some((item) => item.value === 'ALL'));

  if (!selectsAll && !(extended && selects.length === 0)) {
    findings.push({ column: 1, label: 'the ruff configuration does not set `select = ["ALL"]`', line: selects[0]?.line ?? 1, path: file });
  }

  for (const entry of findRuffKey({ key: 'ignore', prefix, toml })) {
    for (const item of entry.node.items) {
      const here = toml.comments.get(item.line);
      const above = toml.comments.get(item.line - 1);
      const reasoned = (here !== undefined && here.text !== '') || (above?.alone === true && above.text !== '');

      if (!reasoned) {
        findings.push({ column: 1, label: `the ignored rule \`${item.value}\` has no reason comment on its line or the line above`, line: item.line, path: file });
      }
    }
  }

  return findings;
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const names = await listSourceFiles({ pattern: /^(?:\.?ruff\.toml|pyproject\.toml)$/u, scope });
    const findings = [];
    const standalone = (await walkFiles({ match: (file) => /^\.?ruff\.toml$/u.test(path.posix.basename(file)), scope })).map((file) => path.posix.dirname(file));

    for (const file of names) {
      const toml = await skipUnreadable({ file, read: async () => readToml({ text: await readFile(path.join(scope, file), 'utf-8') }) });

      if (toml === undefined) {
        continue;
      }

      if (path.posix.basename(file) === 'pyproject.toml') {
        const configured = toml.sections.some((section) => section.join('.').startsWith('tool.ruff')) || toml.entries.some((entry) => entry.path.join('.').startsWith('tool.ruff'));
        const folders = [];

        for (let folder = path.posix.dirname(file); ; folder = path.posix.dirname(folder)) {
          folders.push(folder);

          if (folder === '.') {
            break;
          }
        }

        if (configured) {
          findings.push(...inspectConfig({ file, prefix: 'tool.ruff.', toml }));
        } else if (toml.sections.some((section) => section.join('.') === 'project') && !folders.some((folder) => standalone.includes(folder))) {
          findings.push({ column: 1, label: 'this project has no ruff configuration; add one that selects every rule', line: 1, path: file });
        }
      } else {
        findings.push(...inspectConfig({ file, prefix: '', toml }));
      }
    }

    return findings;
  },
});
