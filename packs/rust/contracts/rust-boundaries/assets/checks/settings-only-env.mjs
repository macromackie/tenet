/** Find each read of the environment, `env::var`, `env::args` or `env::vars`, outside a settings module. */
import { runCheck } from './lib/index.mjs';

const READS = new Set(['args', 'args_os', 'var', 'var_os', 'vars', 'vars_os']);

/**
 * Tell whether a file is a settings module: a `settings` file or a file below a `settings` folder.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
function isSettingsPath({ file }) {
  const parts = file.replace(/\.rs$/u, '').split('/');

  return parts.includes('settings');
}

/**
 * The environment reads of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.value !== 'env' || code[index + 1]?.value !== '::' || code[index - 1]?.value === '.') {
      continue;
    }

    const next = code[index + 2];
    const close = partners.get(index + 2);
    const named = next?.value === '{' && close !== undefined ? code.slice(index + 3, close) : [next];

    for (const found of named.filter((candidate) => candidate !== undefined && READS.has(candidate.value))) {
      violations.push({ label: `\`env::${found?.value}\` reads the environment outside a settings module`, offset: found?.start ?? 0 });
    }
  }

  return violations;
}

/**
 * Tell whether a file is a package's build script, `build.rs` beside its `src` folder, which Cargo hands its inputs
 * only through the environment.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
function isBuildScript({ file }) {
  const parts = file.split('/');

  return parts.at(-1) === 'build.rs' && !parts.includes('src');
}

await runCheck({ inspect, skip: (file) => isSettingsPath({ file }) || isBuildScript({ file }) });
