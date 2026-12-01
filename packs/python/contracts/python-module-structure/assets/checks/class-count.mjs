/** Find each module that defines more than one class at its top level. */
import { runCheck } from './lib/index.mjs';

/** The role files whose classes share one module: a module's error classes and its schema classes. */
const ROLE_FILES = new Set(['errors.py', 'schemas.py']);

/**
 * The top-level classes of one source after the first.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const classes = source.statements.filter((statement) => statement.keyword === 'class');

  return classes.slice(1).map((statement) => ({
    label: `this module already defines the class \`${code[classes[0]?.from + 1]?.value}\`; give each class its own module`,
    offset: code[statement.from]?.start ?? 0,
  }));
}

await runCheck({ inspect, skip: (file) => ROLE_FILES.has(file.split('/').at(-1) ?? '') });
