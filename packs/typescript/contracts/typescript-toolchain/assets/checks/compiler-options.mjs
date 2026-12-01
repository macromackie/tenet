/** Find each `tsconfig.json` that does not set the strict compiler options to true, directly or through `extends`. */
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { isUnreadable, listFiles, locateOffset, noteSkipped, printFindings } from './lib/index.mjs';

/** A configuration file that cannot be followed: an `extends` target is missing or the chain loops. */
class ConfigError extends Error {}

const REQUIRED = ['strict', 'exactOptionalPropertyTypes', 'verbatimModuleSyntax', 'noImplicitOverride', 'erasableSyntaxOnly'];

/**
 * JSON text without `//` and `/* *\/` comments and without trailing commas, as `tsconfig.json` allows.
 * @param {{ text: string }} input
 * @returns {string}
 */
function stripJsonComments({ text }) {
  let output = '';
  let index = 0;

  while (index < text.length) {
    const character = text[index];

    if (character === '"') {
      const end = /"(?:[^"\\\n]|\\.)*"/uy;

      end.lastIndex = index;
      const string = end.exec(text)?.[0] ?? text.slice(index);

      output += string;
      index += string.length;
    } else if (text.startsWith('//', index)) {
      const end = text.indexOf('\n', index);

      index = end === -1 ? text.length : end;
    } else if (text.startsWith('/*', index)) {
      const end = text.indexOf('*/', index + 2);

      index = end === -1 ? text.length : end + 2;
    } else {
      if (character === '}' || character === ']') {
        output = output.replace(/,\s*$/u, '');
      }

      output += character;
      index += 1;
    }
  }

  return output;
}

/**
 * Whether a path names a file.
 * @param {string} file
 * @returns {Promise<boolean>}
 */
async function isFile(file) {
  return stat(file).then((found) => found.isFile(), () => false);
}

/**
 * The file that one `extends` entry names, inside the scope. A relative entry is read from its folder, and a package
 * from a `node_modules` folder in its folder or a parent folder inside the scope.
 * @param {{ entry: string, folder: string, scope: string }} input The entry, the folder of the file that names it, and the scope.
 * @returns {Promise<string>} The path of the named file.
 */
async function resolveExtends({ entry, folder, scope }) {
  const isRelative = entry.startsWith('./') || entry.startsWith('../');
  const roots = [];

  for (let current = folder; ; current = path.dirname(current)) {
    roots.push(isRelative ? current : path.join(current, 'node_modules'));

    if (isRelative || path.relative(scope, current) === '') {
      break;
    }
  }

  for (const root of roots) {
    for (const candidate of [entry, `${entry}.json`, path.join(entry, 'tsconfig.json')]) {
      const file = path.join(root, candidate);
      const isInside = !path.relative(scope, file).startsWith('..');

      if (isInside && (await isFile(file))) {
        return file;
      }
    }
  }

  throw new ConfigError(`${path.relative(scope, folder) || '.'}: cannot find \`${entry}\` inside the scope`);
}

/**
 * The compiler options a configuration file sets, merged over the files it extends.
 * @param {{ file: string, scope: string, seen: readonly string[] }} input The file, the scope and the files already on the chain.
 * @returns {Promise<Record<string, unknown>>}
 */
async function readOptions({ file, scope, seen }) {
  if (seen.includes(file)) {
    throw new Error(`${path.relative(scope, file)}: \`extends\` forms a cycle`);
  }

  const config = JSON.parse(stripJsonComments({ text: await readFile(file, 'utf-8') }));
  const entries = config.extends === undefined ? [] : [config.extends].flat();
  let options = {};

  for (const entry of entries) {
    const base = await resolveExtends({ entry, folder: path.dirname(file), scope });

    options = { ...options, ...(await readOptions({ file: base, scope, seen: [...seen, file] })) };
  }

  return { ...options, ...config.compilerOptions };
}

/**
 * The options of one `tsconfig.json`, or undefined when it compiles nothing.
 * @param {{ file: string, scope: string, text: string }} input The file relative to the scope, the scope and the file's text.
 * @returns {Promise<Record<string, unknown> | undefined>}
 */
async function readConfig({ file, scope, text }) {
  const config = JSON.parse(stripJsonComments({ text }));
  const compilesNothing = Array.isArray(config.files) && config.files.length === 0 && config.include === undefined;

  return compilesNothing ? undefined : readOptions({ file: path.join(scope, file), scope, seen: [] });
}

try {
  const scope = process.argv[2] ?? '.';
  const findings = [];

  for (const file of await listFiles({ match: /^tsconfig\.json$/u, scope })) {
    const text = await readFile(path.join(scope, file), 'utf-8');
    const options = await readConfig({ file, scope, text }).catch((error) => {
      if (!(error instanceof SyntaxError || error instanceof ConfigError || isUnreadable(error))) {
        throw error;
      }

      noteSkipped({ file, reason: error.message });
    });

    if (options === undefined) {
      continue;
    }

    for (const option of REQUIRED.filter((name) => options[name] !== true)) {
      const offset = Math.max(text.indexOf(`"${option}"`), 0);

      findings.push({ ...locateOffset({ offset, text }), label: `\`${option}\` is not true here or in a file this one extends`, path: file });
    }
  }

  printFindings({ findings });
} catch (error) {
  process.stderr.write(`check error: ${error instanceof Error ? error.message : String(error)}\n`);

  process.exitCode = 2;
}
