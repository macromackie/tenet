/** Find each crate that a `use` or `extern crate` names but the package's own `Cargo.toml` does not declare. */
import { findAttributes, findItems, locateOffset, lookup, runScopeCheck } from './lib/index.mjs';
import { listDependencies, readPackageSources } from './package-sources.mjs';

const DECLARING = new Set(['const', 'enum', 'fn', 'mod', 'static', 'struct', 'trait', 'type', 'union']);
const BUILT_IN = new Set(['Self', 'alloc', 'core', 'crate', 'proc_macro', 'self', 'std', 'super', 'test']);

/**
 * The first token of each path a `use` item names with `::` after it: the root of the path, or of
 * each member of a leading `{...}` group. A name without `::` or in upper case is an item in scope, never a crate.
 * @param {{ from: number, source: import('./lib/read-source.mjs').Source, to: number }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function listRoots({ from, source, to }) {
  const { code, partners } = source;
  const start = code[from]?.value === '::' ? from + 1 : from;

  if (code[start]?.value !== '{') {
    return code[start]?.kind === 'identifier' && /^[a-z_]/u.test(code[start]?.name ?? '') && code[start + 1]?.value === '::' && start <= to && code[start - 1]?.value !== '$' ? [code[start]] : [];
  }

  const roots = [];
  let first = start + 1;

  for (let index = start + 1; index <= (partners.get(start) ?? to); index += 1) {
    if (index === partners.get(start) || code[index]?.value === ',') {
      roots.push(...listRoots({ from: first, source, to: index - 1 }));
      first = index + 1;
    } else {
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return roots;
}

/**
 * The undeclared crates of the whole scope.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Finding[]>}
 */
async function inspect({ scope }) {
  const findings = [];

  for (const { package: owner, sources } of await readPackageSources({ scope })) {
    const library = lookup({ key: ['lib', 'name'], value: owner.manifest.value });
    const own = lookup({ key: ['package', 'name'], value: owner.manifest.value });
    const known = new Set([...BUILT_IN, ...listDependencies({ manifest: owner.manifest }).map(({ name }) => name), ...[library, own].filter((name) => typeof name === 'string').map((name) => name.replaceAll('-', '_'))]);
    const parsed = sources.map((source) => ({ items: findItems({ source }), source }));
    const bound = parsed.flatMap(({ source }) => source.code.flatMap((token, index) => (token.kind === 'identifier' && (DECLARING.has(source.code[index - 1]?.value ?? '') || source.code[index - 1]?.value === 'as' || (source.code[index + 1]?.value !== '::' && source.code[index - 1]?.value === '::') || (source.code[index + 1]?.value === '::' && source.code[index + 2]?.value === '{' && source.code.slice(index + 3, (source.partners.get(index + 2) ?? index) + 1).some((member) => member.value === 'self'))) ? [token.name] : [])));
    const local = new Set(bound);
    const usesRustc = parsed.some(({ source }) => findAttributes({ source }).some((attribute) => attribute.inner && attribute.text.includes('rustc_private')));

    for (const { items, source } of parsed) {
      const { code, partners } = source;
      const skipped = code.flatMap((token, index) => (token.value === '!' && code[index - 1]?.kind === 'identifier' && ['(', '[', '{'].includes(code[index + 1]?.value ?? '') ? [[index + 1, partners.get(index + 1) ?? index + 1]] : []));
      const macros = items.filter((item) => item.kind === 'macro_rules').map((item) => [item.first, item.end]);

      for (const item of items.filter((found) => (found.kind === 'use' || found.kind === 'extern crate') && ![...skipped, ...macros].some(([first, last]) => found.first >= first && found.end <= last))) {
        const roots = item.kind === 'use' ? listRoots({ from: item.keyword + 1, source, to: item.end - 1 }) : [code[item.keyword + 2]];

        for (const root of roots.filter((found) => found !== undefined && !known.has(found.name) && !local.has(found.name) && !(usesRustc && found.name.startsWith('rustc_')))) {
          findings.push({ ...locateOffset({ offset: root?.start ?? 0, text: source.text }), label: `\`${root?.name}\` is used but not declared in the \`Cargo.toml\` of its package`, path: source.path });
        }
      }
    }
  }

  return findings;
}

await runScopeCheck({ inspect });
