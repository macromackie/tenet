/** Find each external command that runs through a shell with `-c`, `/C` or `-Command`. */
import { runCheck } from './lib/index.mjs';

const UNIX_SHELLS = new Set(['ash', 'bash', 'dash', 'fish', 'ksh', 'sh', 'zsh']);
const WINDOWS_SHELLS = new Set(['cmd', 'powershell', 'pwsh']);
const UNIX_FLAG = /^-[a-zA-Z]*c$/u;
const CMD_FLAG = /^\/[ck]$/iu;
const POWERSHELL_FLAG = /^-(?:c|command|encodedcommand|ec)$/iu;

/**
 * The text of a string token without its prefix and quotes.
 * @param {import('./lib/tokenize-source.mjs').Token} token
 * @returns {string}
 */
function readText(token) {
  const open = token.value.indexOf('"');
  const hashes = token.value.slice(0, open).includes('r') ? token.value.length - token.value.lastIndexOf('"') - 1 : 0;

  return token.value.slice(open + 1, token.value.length - 1 - hashes);
}

/**
 * The shell a program path names, such as `bash` for `/bin/bash`, or an empty string.
 * @param {string} program
 * @returns {string}
 */
function readShell(program) {
  const name = program.split(/[/\\]/u).at(-1)?.toLowerCase().replace(/\.exe$/u, '') ?? '';

  return UNIX_SHELLS.has(name) || WINDOWS_SHELLS.has(name) ? name : '';
}

/**
 * Tell whether a flag makes the named shell parse a command line.
 * @param {{ flag: string, shell: string }} input
 * @returns {boolean}
 */
function isCommandFlag({ flag, shell }) {
  if (shell === 'cmd') {
    return CMD_FLAG.test(flag);
  }

  return shell === 'powershell' || shell === 'pwsh' ? POWERSHELL_FLAG.test(flag) : UNIX_FLAG.test(flag);
}

/**
 * The index of the first string flag in an `.arg(...)` or `.args(...)` group after `from` that
 * makes `shell` parse a command line, or -1.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, partners: ReadonlyMap<number, number>, shell: string, until: number }} input
 * @returns {number}
 */
function findFlag({ code, from, partners, shell, until }) {
  for (let index = from; index < until; index += 1) {
    const isArgs = code[index]?.value === '.' && ['arg', 'args'].includes(code[index + 1]?.value ?? '') && code[index + 2]?.value === '(';
    const close = isArgs ? (partners.get(index + 2) ?? index + 2) : index;

    for (let inside = index + 3; isArgs && inside < close; inside += 1) {
      const token = code[inside];

      if (token?.kind === 'string' && isCommandFlag({ flag: readText(token), shell })) {
        return inside;
      }
    }
  }

  return -1;
}

/**
 * The index of the bracket that closes what holds `from`, or of the `;` that ends its statement when `statement` is true.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, partners: ReadonlyMap<number, number>, statement: boolean }} input
 * @returns {number}
 */
function findEnd({ code, from, partners, statement }) {
  let index = from;

  while (index < code.length && !(statement && code[index]?.value === ';') && !['}', ')', ']'].includes(code[index]?.value ?? '')) {
    index = ['(', '[', '{'].includes(code[index]?.value ?? '') ? (partners.get(index) ?? index) + 1 : index + 1;
  }

  return index;
}

/**
 * The variable a `let` statement binds to the command that starts at `start`, or an empty string.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], start: number }} input
 * @returns {string}
 */
function readBinding({ code, start }) {
  let index = start;

  while (code[index - 1]?.value === '::' || code[index - 2]?.value === '::') {
    index -= code[index - 1]?.value === '::' ? 2 : 1;
  }

  const hasLet = code[index - 1]?.value === '=' && code[index - 2]?.kind === 'identifier';
  const before = code[index - 3]?.value === 'mut' ? code[index - 4] : code[index - 3];

  return hasLet && before?.value === 'let' ? (code[index - 2]?.name ?? '') : '';
}

/**
 * The shell command lines of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const flagged = new Set();

  code.forEach((token, index) => {
    const isNew = token.value === 'Command' && code[index + 1]?.value === '::' && code[index + 2]?.value === 'new' && code[index + 3]?.value === '(';
    const program = code[index + 4];
    const shell = isNew && program?.kind === 'string' && code[index + 5]?.value === ')' ? readShell(readText(program)) : '';

    if (shell !== '') {
      const end = findEnd({ code, from: index + 6, partners, statement: true });
      const binding = readBinding({ code, start: index });
      const chained = findFlag({ code, from: index + 6, partners, shell, until: end });
      const later = binding === '' ? -1 : findBoundFlag({ binding, code, from: end, partners, shell });
      const found = chained === -1 ? later : chained;

      if (found !== -1) {
        flagged.add(found);
      }
    }

    const second = code[index + 2];
    const isPair = token.kind === 'string' && readShell(readText(token)) !== '' && code[index + 1]?.value === ',' && second?.kind === 'string';

    if (isPair && isCommandFlag({ flag: readText(second), shell: readShell(readText(token)) })) {
      flagged.add(index + 2);
    }
  });

  return [...flagged].map((index) => ({ label: 'a command line is run through a shell; call the program with an argument list instead', offset: code[index]?.start ?? 0 }));
}

/**
 * The flag that `binding.arg(...)` or `binding.args(...)` passes after `from`, within the same block.
 * @param {{ binding: string, code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, partners: ReadonlyMap<number, number>, shell: string }} input
 * @returns {number}
 */
function findBoundFlag({ binding, code, from, partners, shell }) {
  const until = findEnd({ code, from, partners, statement: false });

  for (let index = from; index < until; index += 1) {
    if (code[index]?.name === binding && code[index + 1]?.value === '.') {
      const found = findFlag({ code, from: index + 1, partners, shell, until: findEnd({ code, from: index + 1, partners, statement: true }) });

      if (found !== -1) {
        return found;
      }
    }
  }

  return -1;
}

await runCheck({ inspect });
