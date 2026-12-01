/** Read the identity, parents and functions of an Alembic revision file. */
import { readStringBody } from './lib/index.mjs';

/** @typedef {import('./lib/read-statements.mjs').Statement} Statement */

/**
 * One revision file. `parents` holds the revisions `down_revision` names, empty for `None`.
 * `revises` holds the names on the docstring's `Revises:` line, or is undefined without one.
 * @typedef {{ readonly downgrade: Statement | undefined, readonly parents: readonly string[], readonly revises: readonly string[] | undefined, readonly revision: string, readonly revisionOffset: number, readonly upgrade: Statement | undefined }} Revision
 */

const REVISION_FILE = /(?:^|\/)(?:alembic|migrations)\/versions\/[^/]+\.py$/u;

/**
 * Tell whether a file is an Alembic revision file, under `alembic/versions/` or `migrations/versions/`.
 * @param {{ file: string }} input The path relative to the scope.
 * @returns {boolean}
 */
export function isRevisionFile({ file }) {
  return REVISION_FILE.test(file);
}

/**
 * The string values of an assignment's right side: one string, `None`, or a tuple or list of strings.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], statement: Statement }} input
 * @returns {readonly string[]}
 */
function readValues({ code, statement }) {
  const equals = code.slice(statement.from, statement.to).findIndex((token) => token.value === '=');

  return code.slice(statement.from + equals + 1, statement.to).filter((token) => token.kind === 'string').map((token) => readStringBody({ token }));
}

/**
 * The names on the `Revises:` line of a module docstring.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], first: Statement | undefined }} input
 * @returns {readonly string[] | undefined}
 */
function readRevises({ code, first }) {
  const strings = first === undefined ? [] : code.slice(first.from, first.to);
  const isDocstring = strings.length > 0 && strings.every((token) => token.kind === 'string');
  const line = isDocstring ? /^Revises:(?<names>.*)$/mu.exec(strings.map((token) => readStringBody({ token })).join('')) : null;

  return line?.groups?.names.split(',').map((name) => name.trim()).filter((name) => name !== '');
}

/**
 * Read a revision from a source, or undefined when the file assigns no `revision`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {Revision | undefined}
 */
export function readRevision({ source }) {
  const { code, statements } = source;
  const assigned = (/** @type {string} */ name) => statements.find((statement) => !statement.compound && code[statement.from]?.value === name && ['=', ':'].includes(code[statement.from + 1]?.value ?? ''));
  const functionNamed = (/** @type {string} */ name) => statements.find((statement) => statement.keyword === 'def' && code[statement.from + 1]?.value === name);
  const revision = assigned('revision');
  const down = assigned('down_revision');

  if (revision === undefined) {
    return undefined;
  }

  return {
    downgrade: functionNamed('downgrade'),
    parents: down === undefined ? [] : readValues({ code, statement: down }),
    revises: readRevises({ code, first: statements[0] }),
    revision: readValues({ code, statement: revision })[0] ?? '',
    revisionOffset: code[revision.from]?.start ?? 0,
    upgrade: functionNamed('upgrade'),
  };
}

/**
 * Tell whether a function does nothing: its body holds only a docstring, `pass` or `...`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], statement: Statement | undefined }} input
 * @returns {boolean}
 */
export function isEmptyFunction({ code, statement }) {
  return (statement?.body ?? []).every((inner) => {
    const tokens = code.slice(inner.from, inner.to);

    return !inner.compound && (tokens.every((token) => token.kind === 'string') || (tokens.length === 1 && ['...', 'pass'].includes(tokens[0]?.value ?? '')));
  });
}
