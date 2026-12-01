/** Read every call of a source with its dotted name resolved through the imports. */
import { findImports } from './lib/index.mjs';

/**
 * One call. `name` is the dotted callee with its first part replaced by what the import bound
 * it to, such as `subprocess.run` for `sp.run` after `import subprocess as sp`. `bare` is true
 * when the first part is not an import, such as a builtin or a local name.
 * @typedef {{ readonly bare: boolean, readonly first: number, readonly name: string, readonly open: number }} Call
 */

/**
 * The calls of a source, in order. Calls on an expression, such as `make().run()`, are left out.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Call[]}
 */
export function readCalls({ source }) {
  const { code } = source;
  const bound = new Map();

  for (const binding of findImports({ source })) {
    const base = binding.level > 0 ? '.'.repeat(binding.level) + binding.module : binding.module;
    const target = binding.name === '' ? (binding.bound === binding.module.split('.')[0] ? binding.bound : base) : `${base}.${binding.name}`;

    bound.set(binding.bound, target);
  }

  const calls = [];

  for (let index = 0; index < code.length; index += 1) {
    const previous = code[index - 1]?.value ?? '';

    if (code[index]?.kind !== 'name' || previous === '.' || previous === 'def' || previous === 'class') {
      continue;
    }

    let end = index;

    while (code[end + 1]?.value === '.' && code[end + 2]?.kind === 'name') {
      end += 2;
    }

    if (code[end + 1]?.value !== '(') {
      continue;
    }

    const parts = code.slice(index, end + 1).filter((token) => token.value !== '.').map((token) => token.value);
    const head = parts[0] ?? '';

    calls.push({ bare: !bound.has(head), first: index, name: [bound.get(head) ?? head, ...parts.slice(1)].join('.'), open: end + 1 });
  }

  return calls;
}
