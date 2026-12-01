/** The files a `package.json` lists as its public entry points. */
import path from 'node:path';

/**
 * Every string in a value of a manifest field, however deeply `exports` nests them.
 * @param {{ value: unknown }} input
 * @returns {readonly string[]}
 */
function listStrings({ value }) {
  if (typeof value === 'string') {
    return [value];
  }

  return typeof value === 'object' && value !== null ? Object.values(value).flatMap((inner) => listStrings({ value: inner })) : [];
}

/**
 * The entry points of one package, as a test on a source file's path without its extension. A
 * listed `./dist/index.js` also covers `src/index.ts`, and a `*` pattern covers every file under its prefix.
 * @param {{ dir: string, json: Record<string, unknown> }} input
 * @returns {(input: { stem: string }) => boolean}
 */
export function readEntryPoints({ dir, json }) {
  const targets = ['bin', 'exports', 'main', 'module', 'types'].flatMap((field) => listStrings({ value: json[field] }));
  const listed = targets.map((target) => {
    const bare = target.startsWith('./') ? target.slice(2) : target;
    const stem = bare.endsWith('.d.ts') ? bare.slice(0, -'.d.ts'.length) : bare.slice(0, bare.length - path.posix.extname(bare).length);

    return stem.includes('*') ? { pattern: true, parts: stem.slice(0, stem.indexOf('*')).split('/').filter(Boolean) } : { pattern: false, parts: stem.split('/') };
  });

  return ({ stem }) => {
    const own = (dir === '' ? stem : stem.slice(dir.length + 1)).split('/');

    return listed.some((entry) => {
      const full = entry.pattern ? own.slice(0, entry.parts.length).join('/') === entry.parts.join('/') : own.join('/') === entry.parts.join('/');
      const tail = entry.parts.length > 1 && own.length > 1 && (entry.pattern ? own.slice(1, entry.parts.length).join('/') === entry.parts.slice(1).join('/') : own.slice(1).join('/') === entry.parts.slice(1).join('/'));

      return full || tail;
    });
  };
}
