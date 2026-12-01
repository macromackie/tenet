/** Find each load through `pickle` or `marshal`, `yaml.load` without a safe loader, and `torch.load` without `weights_only=True`. */
import { findDefinitions, runCheck, splitArguments } from './lib/index.mjs';
import { readCalls } from './read-calls.mjs';

const CODE_FORMATS = new Set(['cloudpickle.load', 'cloudpickle.loads', 'dill.load', 'dill.loads', 'marshal.load', 'marshal.loads', 'pickle.Unpickler', 'pickle.load', 'pickle.loads', 'yaml.unsafe_load', 'yaml.unsafe_load_all']);
const SAFE_LOADERS = new Set(['BaseLoader', 'CBaseLoader', 'CSafeLoader', 'SafeLoader']);

/**
 * The names of the loader classes of one source that are safe: the known ones and the classes
 * defined here that extend one.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<string>}
 */
function readSafeLoaders({ source }) {
  const { code, partners } = source;
  const safe = new Set(SAFE_LOADERS);
  const classes = findDefinitions({ source }).filter((definition) => definition.kind === 'class' && definition.open >= 0);

  for (let pass = 0; pass < classes.length; pass += 1) {
    for (const definition of classes) {
      const bases = code.slice(definition.open + 1, partners.get(definition.open) ?? definition.open);

      if (bases.some((token) => safe.has(token.value))) {
        safe.add(code[definition.name]?.value ?? '');
      }
    }
  }

  return safe;
}

/**
 * The deserialization calls of one source that can run code.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const safe = readSafeLoaders({ source });
  const violations = [];

  for (const call of readCalls({ source })) {
    const offset = code[call.first]?.start ?? 0;
    const parts = splitArguments({ code, open: call.open, partners });
    const keyword = (name) => parts.find(({ from }) => code[from]?.value === name && code[from + 1]?.value === '=');
    let label = '';

    if (CODE_FORMATS.has(call.name)) {
      label = `\`${call.name}\` can run code while it loads; use JSON or \`yaml.safe_load\``;
    } else if (call.name === 'yaml.load' || call.name === 'yaml.load_all') {
      const named = keyword('Loader');
      const loader = named === undefined ? parts.filter(({ from }) => !(code[from]?.kind === 'name' && code[from + 1]?.value === '='))[1] : { from: named.from + 2, to: named.to };

      if (loader === undefined || !safe.has(code[loader.to - 1]?.value ?? '')) {
        label = `\`${call.name}\` without a safe loader can run code; use \`yaml.safe_load\` or pass \`Loader=yaml.SafeLoader\``;
      }
    } else if (call.name === 'torch.load') {
      const named = keyword('weights_only');

      if (named === undefined || named.to !== named.from + 3 || code[named.from + 2]?.value !== 'True') {
        label = '`torch.load` without `weights_only=True` can run code; pass `weights_only=True`';
      }
    }

    if (label !== '') {
      violations.push({ label, offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
