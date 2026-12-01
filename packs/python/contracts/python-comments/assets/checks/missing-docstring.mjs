/** Find each public module, class, function, method and `__init__` that has no docstring. */
import path from 'node:path';
import { findDefinitions, runCheck, readStringBody } from './lib/index.mjs';
import { readDocstrings } from './read-docstrings.mjs';

const EXEMPT_DECORATORS = new Set(['overload', 'typing.overload', 'typing_extensions.overload']);

/**
 * The names `__all__` lists, read from its top-level assignments, or undefined without one.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<string> | undefined}
 */
function readExports({ source }) {
  const { code } = source;
  const heads = source.statements.filter((statement) => code[statement.from]?.value === '__all__' && ['=', '+=', ':'].includes(code[statement.from + 1]?.value ?? ''));

  if (heads.length === 0) {
    return undefined;
  }

  return new Set(heads.flatMap((statement) => code.slice(statement.from, statement.to).filter((token) => token.kind === 'string').map((token) => readStringBody({ token }))));
}

/**
 * The definitions that are public: not private, not nested in a function, and, at the top of a
 * module with `__all__`, listed in it.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/find-definitions.mjs').Definition[]}
 */
function findPublic({ source }) {
  const exported = readExports({ source });
  const definitions = findDefinitions({ source });
  const publicStatements = new Set();
  const found = [];

  for (const definition of definitions) {
    const name = source.code[definition.name]?.value ?? '';
    const owner = definition.owner;
    const isInitializer = name === '__init__' && owner?.keyword === 'class';
    const isNamed = !name.startsWith('_') && (owner !== undefined || exported === undefined || exported.has(name));
    const isReachable = owner === undefined || publicStatements.has(owner);
    const isExempt = definition.decorators.some((decorator) => EXEMPT_DECORATORS.has(decorator.name) || decorator.name.endsWith('.setter') || decorator.name.endsWith('.deleter'));

    if ((isNamed || isInitializer) && isReachable && !isExempt) {
      found.push(definition);
    }

    if (isNamed && isReachable && definition.kind === 'class') {
      publicStatements.add(definition.statement);
    }
  }

  return found;
}

/**
 * The public names of one source that lack a docstring.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const documented = new Set(readDocstrings({ source }).map((docstring) => docstring.definition ?? 'module'));
  const violations = [];
  const isModulePublic = !path.basename(source.path).startsWith('_') || path.basename(source.path) === '__init__.py' || path.basename(source.path) === '__main__.py';

  if (isModulePublic && source.code.length > 0 && !documented.has('module')) {
    violations.push({ label: 'open this public module with a docstring that summarizes it', offset: source.code[0]?.start ?? 0 });
  }

  for (const definition of findPublic({ source })) {
    if (!documented.has(definition.statement)) {
      violations.push({ label: `add a docstring to the public ${definition.kind} \`${source.code[definition.name]?.value}\``, offset: source.code[definition.name]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
