/** Find each use of the ECB cipher mode, `hashlib.md5` or `hashlib.sha1`. */
import { findImports, readStringBody, runCheck, splitArguments, walkStatements } from './lib/index.mjs';

const WEAK_HASHES = new Set(['md5', 'sha1']);
const NAMED_HASH_CALLS = new Set(['hashlib.new', 'hashlib.pbkdf2_hmac', 'hmac.digest', 'hmac.new']);

/**
 * Tell whether the call that opens at `open` passes `usedforsecurity=False`, which marks a hash
 * that protects no secret.
 * @param {{ open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function isNotForSecurity({ open, source }) {
  const { code } = source;

  if (code[open]?.value !== '(') {
    return false;
  }

  return splitArguments({ code, open, partners: source.partners }).some(({ from, to }) => code[from]?.value === 'usedforsecurity' && code[from + 1]?.value === '=' && code[from + 2]?.value === 'False' && to === from + 3);
}

/**
 * The weak primitives of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];
  const modules = new Map();
  const hashes = new Set();

  for (const binding of findImports({ source })) {
    const root = binding.module.split('.')[0] ?? '';

    if (binding.name === '' && (binding.module === 'hashlib' || binding.module === 'hmac')) {
      modules.set(binding.bound, binding.module);
    } else if (binding.name === '' && (root === 'hashlib' || root === 'hmac') && binding.bound === root) {
      modules.set(root, root);
    } else if (binding.level === 0 && binding.module === 'hashlib' && WEAK_HASHES.has(binding.name)) {
      hashes.add(binding.bound);
    }
  }

  const imported = new Set();

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      if (statement.keyword === 'import' || statement.keyword === 'from') {
        for (let index = statement.from; index < statement.to; index += 1) {
          imported.add(index);
        }
      }
    },
  });

  code.forEach((token, index) => {
    if (imported.has(index)) {
      return;
    }

    const afterDot = code[index - 1]?.value === '.';
    const module = modules.get(token.value);

    if (token.kind === 'name' && ['ECB', 'MODE_ECB'].includes(token.value) && !['class', 'def'].includes(code[index - 1]?.value ?? '')) {
      violations.push({ label: 'the ECB cipher mode shows patterns in the plaintext; use an authenticated mode such as AES-GCM', offset: token.start });
    } else if (token.kind === 'name' && module === 'hashlib' && !afterDot && code[index + 1]?.value === '.' && WEAK_HASHES.has(code[index + 2]?.value ?? '') && !isNotForSecurity({ open: index + 3, source })) {
      violations.push({ label: `\`hashlib.${code[index + 2]?.value}\` is broken; use \`hashlib.sha256\` or a password hash such as \`scrypt\``, offset: token.start });
    } else if (token.kind === 'name' && hashes.has(token.value) && !afterDot && !isNotForSecurity({ open: index + 1, source })) {
      violations.push({ label: `\`${token.value}\` is MD5 or SHA-1, which is broken; use \`hashlib.sha256\` or a password hash such as \`scrypt\``, offset: token.start });
    } else if (token.kind === 'name' && module !== undefined && !afterDot && code[index + 1]?.value === '.' && code[index + 3]?.value === '(' && NAMED_HASH_CALLS.has(`${module}.${code[index + 2]?.value}`)) {
      for (const { from, to } of splitArguments({ code, open: index + 3, partners: source.partners })) {
        const argument = code[to - 1];

        if ((to === from + 1 || (to === from + 3 && code[from + 1]?.value === '=')) && argument?.kind === 'string' && WEAK_HASHES.has(readStringBody({ token: argument }).toLowerCase())) {
          violations.push({ label: 'this names MD5 or SHA-1, which is broken; name `sha256` or use a password hash such as `scrypt`', offset: argument.start });
        }
      }
    } else if (token.kind === 'string' && ['(', '='].includes(code[index - 1]?.value ?? '')) {
      const body = readStringBody({ token });

      if (!/\s/u.test(body) && body.toLowerCase().split(/[^a-z0-9]+/u).includes('ecb')) {
        violations.push({ label: 'this names the ECB cipher mode, which shows patterns in the plaintext; use an authenticated mode such as AES-GCM', offset: token.start });
      }
    }
  });

  return violations;
}

await runCheck({ inspect });
