/** Find each `tracing` span or event macro called outside the crate's telemetry module. */
import { findItems, findTestSpans, isInSpans, isTestPath, runCheck } from './lib/index.mjs';

const MACROS = new Set(['debug', 'debug_span', 'error', 'error_span', 'event', 'info', 'info_span', 'span', 'trace', 'trace_span', 'warn', 'warn_span']);

/**
 * Tell whether a path is a telemetry module file: `telemetry.rs` or a file below a `telemetry` folder.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
function isTelemetryPath({ file }) {
  const parts = file.split('/');

  return parts.slice(0, -1).includes('telemetry') || parts.at(-1) === 'telemetry.rs';
}

/**
 * The macros that a source imports from `tracing`, or every macro for a glob import.
 * @param {{ items: readonly import('./lib/find-items.mjs').Item[], source: import('./lib/read-source.mjs').Source }} input
 * @returns {Set<string>}
 */
function readImports({ items, source }) {
  const imported = new Set();

  for (const item of items.filter((found) => found.kind === 'use')) {
    const tokens = source.code.slice(item.keyword + 1, item.end);
    const first = tokens[0]?.value === '::' ? tokens[1] : tokens[0];

    if (first?.value === 'tracing') {
      for (const token of tokens) {
        if (MACROS.has(token.value)) {
          imported.add(token.value);
        }

        if (token.value === '*') {
          MACROS.forEach((name) => imported.add(name));
        }
      }
    }
  }

  return imported;
}

/**
 * The span and event macro calls of one source that sit outside a telemetry module.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const items = findItems({ source });
  const imported = readImports({ items, source });
  const exempt = [...findTestSpans({ items }), ...items.filter((item) => item.kind === 'mod' && item.name === 'telemetry' && item.body !== -1).map((item) => /** @type {const} */ ([item.first, item.end]))];

  return code.flatMap((token, index) => {
    const called = token.kind === 'identifier' && MACROS.has(token.value) && code[index + 1]?.value === '!' && ['(', '[', '{'].includes(code[index + 2]?.value ?? '');
    const qualified = code[index - 1]?.value === '::' && code[index - 2]?.value === 'tracing';
    const bare = code[index - 1]?.value !== '::' && code[index - 1]?.value !== '.' && imported.has(token.value);

    return called && (qualified || bare) && !isInSpans({ index, spans: exempt })
      ? [{ label: `\`${token.value}!\` creates a span or event outside the telemetry module; call a function of that module instead`, offset: token.start }]
      : [];
  });
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) || isTelemetryPath({ file }) });
