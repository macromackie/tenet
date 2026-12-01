/** Find each library crate that depends on `tracing-subscriber` or `opentelemetry_sdk`. */
import { readCargo, runScopeCheck } from './lib/index.mjs';

const FORBIDDEN = new Set(['opentelemetry_sdk', 'tracing_subscriber']);
const TABLES = new Set(['build-dependencies', 'dependencies']);

/**
 * The dependency tables of a manifest: top level and per target.
 * @param {{ value: Record<string, unknown> }} input
 * @returns {readonly Record<string, unknown>[]}
 */
function listTables({ value }) {
  const tables = Object.entries(value).filter(([key]) => TABLES.has(key)).map(([, table]) => table);
  const targets = typeof value.target === 'object' && value.target !== null ? Object.values(value.target) : [];

  for (const target of targets) {
    tables.push(...Object.entries(target).filter(([key]) => TABLES.has(key)).map(([, table]) => table));
  }

  return tables.filter((table) => typeof table === 'object' && table !== null);
}

/**
 * The crate a dependency entry names: its `package` rename, or its key.
 * @param {{ key: string, spec: unknown }} input
 * @returns {string}
 */
function readCrate({ key, spec }) {
  const renamed = typeof spec === 'object' && spec !== null ? spec.package : undefined;

  return (typeof renamed === 'string' ? renamed : key).replaceAll('-', '_');
}

await runScopeCheck({
  inspect: async ({ scope }) => {
    const cargo = await readCargo({ scope });
    const findings = [];

    for (const found of cargo.packages) {
      const isBinary = found.roots.some((root) => /^src\/(?:main\.rs|bin\/)/u.test(root.slice(found.folder === '' ? 0 : found.folder.length + 1))) || Array.isArray(found.manifest.value.bin);

      if (found.library === '' || isBinary) {
        continue;
      }

      for (const table of listTables({ value: found.manifest.value })) {
        for (const [key, spec] of Object.entries(table).filter(([name, entry]) => FORBIDDEN.has(readCrate({ key: name, spec: entry })))) {
          const entry = found.manifest.entries.find((candidate) => candidate.key.includes(key));

          findings.push({ column: 1, label: `library crate depends on \`${key}\`; only an application binary installs a subscriber`, line: entry?.line ?? 1, path: found.manifest.path });
        }
      }
    }

    return findings;
  },
});
