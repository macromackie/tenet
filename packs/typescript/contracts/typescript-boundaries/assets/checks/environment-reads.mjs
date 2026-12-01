/** Find each `process.env` and `import.meta.env` outside a module named `settings` or `config`. Test files are left out. */
import { runCheck } from './lib/index.mjs';

const SETTINGS_NAMES = new Set(['config', 'settings']);
const TEST_FILE = /(?:\.(?:spec|test)\.[cm]?tsx?$)|(?:^|\/)__tests__\//u;
const SETTINGS_FILE = /^(?:.+\.)?(?:config|settings)\.[cm]?tsx?$/u;

/**
 * Tell whether a file is a settings module: it or a folder above it is named `settings` or `config`.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
function isSettingsModule({ file }) {
  const parts = file.split('/');

  return parts.slice(0, -1).some((part) => SETTINGS_NAMES.has(part)) || SETTINGS_FILE.test(parts.at(-1) ?? '');
}

/**
 * The environment reads of one source that is not a settings module.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  if (isSettingsModule({ file: source.path }) || TEST_FILE.test(source.path)) {
    return [];
  }

  const { code } = source;

  return code.flatMap((token, index) => {
    const processEnv = token.value === 'process' && code[index - 1]?.value !== '.' && code[index + 1]?.value === '.' && code[index + 2]?.value === 'env';
    const metaEnv = token.value === 'import' && code[index + 1]?.value === '.' && code[index + 2]?.value === 'meta' && code[index + 3]?.value === '.' && code[index + 4]?.value === 'env';

    if (!processEnv && !metaEnv) {
      return [];
    }

    return [{ label: `${processEnv ? '`process.env`' : '`import.meta.env`'} is read outside a settings module; read it in \`settings.ts\` or \`config.ts\` and pass the value in`, offset: token.start }];
  });
}

await runCheck({ inspect });
