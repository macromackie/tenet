/** Find each root lint table that does not deny `unreachable_pub` and the three Clippy visibility lints. */
import { isDenied, lineOf, listRoots, readLevel } from './cargo-roots.mjs';
import { lookup, readCargo, runScopeCheck } from './lib/index.mjs';

const LINTS = [['rust', 'unreachable_pub'], ['clippy', 'field_scoped_visibility_modifiers'], ['clippy', 'multiple_inherent_impl'], ['clippy', 'partial_pub_fields']];

/**
 * The visibility lints that one root leaves undenied.
 * @param {{ root: import('./cargo-roots.mjs').Root }} input
 * @returns {readonly import('./lib/run-check.mjs').Finding[]}
 */
function inspectRoot({ root }) {
  const { manifest } = root;
  const restriction = isDenied({ value: lookup({ key: [...root.lints, 'clippy', 'restriction'], value: manifest.value }) });

  return LINTS.filter(([tool = '', lint = '']) => {
    const value = lookup({ key: [...root.lints, tool, lint], value: manifest.value });

    return !(isDenied({ value }) || (tool === 'clippy' && restriction && readLevel({ value }) === ''));
  }).map(([tool = '', lint = '']) => ({ column: 1, label: `\`${tool}::${lint}\` is not denied in \`[${[...root.lints, tool].join('.')}]\``, line: lineOf({ key: [...root.lints, tool, lint], manifest }), path: manifest.path }));
}

await runScopeCheck({ inspect: async ({ scope }) => listRoots({ cargo: await readCargo({ scope }) }).flatMap((root) => inspectRoot({ root })) });
