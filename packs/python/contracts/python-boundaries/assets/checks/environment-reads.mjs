/** Find each read of `os.environ`, `os.getenv` or `sys.argv` outside a settings module. */
import { findImports, runCheck } from './lib/index.mjs';

const READS = new Map([
  ['os', new Set(['environ', 'environb', 'getenv', 'getenvb'])],
  ['sys', new Set(['argv'])],
]);

/**
 * Tell whether a file is a settings module: its name or one of its folders is `settings`.
 * @param {string} file
 * @returns {boolean}
 */
function isSettingsModule(file) {
  const parts = file.split('/');
  const stem = (parts.at(-1) ?? '').replace(/\.py$/u, '');

  return stem === 'settings' || parts.slice(0, -1).includes('settings');
}

/**
 * Tell whether the environment mapping at `index` is only written: `os.environ["X"] = value`.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function isAssignedItem({ index, source }) {
  const { code, partners } = source;

  if (code[index + 1]?.value !== '[') {
    return false;
  }

  const close = partners.get(index + 1) ?? index;

  return code[close + 1]?.value === '=';
}

/**
 * The reads of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];
  const modules = new Map();

  for (const binding of findImports({ source })) {
    const root = binding.module.split('.')[0] ?? '';

    if (binding.name === '' && READS.has(binding.module) && binding.bound !== root) {
      modules.set(binding.bound, binding.module);
    } else if (binding.name === '' && READS.has(root) && binding.bound === root) {
      modules.set(root, root);
    } else if (binding.level === 0 && READS.get(binding.module)?.has(binding.name)) {
      violations.push({ label: `this import brings \`${binding.module}.${binding.name}\` into a module that is not a settings module; read it in the settings module`, offset: binding.offset });
    }
  }

  code.forEach((token, index) => {
    const module = modules.get(token.value);
    const member = code[index + 2]?.value ?? '';

    if (token.kind === 'name' && module !== undefined && code[index - 1]?.value !== '.' && code[index + 1]?.value === '.' && READS.get(module)?.has(member) && !isAssignedItem({ index: index + 2, source })) {
      violations.push({ label: `\`${module}.${member}\` is read outside a settings module; read it in the settings module and pass the value in`, offset: token.start });
    }
  });

  return violations;
}

await runCheck({ inspect, skip: isSettingsModule });
