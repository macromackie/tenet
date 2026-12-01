/**
 * What the pack tests share: the clauses of each contract, the contracts that are finished,
 * and a synced copy of each contract's assets with the pack's `lib/` in `assets/checks/lib/`,
 * laid out the way sync writes it.
 */
import { execFile } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { availableParallelism, tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

/** The most a check may print in a test. */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/** The checks running now, and the ones that wait for a free core. */
let running = 0;
const waiting = [];

export const PACK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONTRACTS = path.join(PACK, 'contracts');
export const KINDS = ['bug', 'good', 'rewrite'];
const CHECK_LINE = /^Check: `(?<command>[^`]+)`$/mu;

/** Every contract folder of the pack, sorted. */
export const NAMES = readdirSync(CONTRACTS).filter((name) => statSync(path.join(CONTRACTS, name)).isDirectory()).toSorted();

/** A contract is finished when it has an `assets/cases` folder; it must then be complete. */
export const FINISHED = NAMES.filter((name) => existsSync(path.join(CONTRACTS, name, 'assets/cases')));

/**
 * The slug of a clause sentence, as the contract format defines the clause id.
 * @param {string} sentence
 */
export function slug(sentence) {
  const dashed = sentence.toLowerCase().replaceAll(/[^a-z0-9]+/gu, '-').replaceAll(/^-+|-+$/gu, '');
  if (dashed.length <= 64) {
    return dashed;
  }
  const cut = dashed.slice(0, 65);
  return cut[64] === '-' ? dashed.slice(0, 64) : cut.slice(0, cut.lastIndexOf('-'));
}

/**
 * The document of a contract and its clauses: sentence, id, source line and check command.
 * @param {string} name
 */
export function readContract(name) {
  const text = readFileSync(path.join(CONTRACTS, name, 'CONTRACT.md'), 'utf-8');
  const clauses = text.split(/^## /mu).slice(1).map((section) => {
    const sentence = section.slice(0, section.indexOf('\n'));
    const command = CHECK_LINE.exec(section)?.groups?.command;
    return { command, id: slug(sentence), sentence, source: section.split('\n')[2] };
  });
  return { clauses, text };
}

/**
 * The cases file of a clause, parsed, with its raw text.
 * @param {{ assets: string, id: string }} input
 */
export function readCases({ assets, id }) {
  const text = readFileSync(path.join(assets, 'cases', `${id}.json`), 'utf-8');
  return { cases: JSON.parse(text), text };
}

/** @param {unknown} value */
export function canonical(value) {
  if (Array.isArray(value)) {
    return value.map(canonical);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(Object.keys(value).toSorted().map((key) => [key, canonical(value[key])]));
  }
  return value;
}

/**
 * Copy every finished contract's assets to a temp folder with the pack's lib beside its checks.
 * @returns {{ assetsOf: (name: string) => string, remove: () => void }}
 */
export function syncFinished() {
  const root = mkdtempSync(path.join(tmpdir(), 'python-pack-'));
  for (const name of FINISHED) {
    const assets = path.join(root, name, 'assets');
    cpSync(path.join(CONTRACTS, name, 'assets'), assets, { recursive: true });
    if (existsSync(path.join(assets, 'checks'))) {
      cpSync(path.join(PACK, 'lib'), path.join(assets, 'checks/lib'), { recursive: true });
    }
  }
  return { assetsOf: (name) => path.join(root, name, 'assets'), remove: () => rmSync(root, { force: true, recursive: true }) };
}

/**
 * Run one check command on one tree, with `{assets}` and `{scope}` expanded, from the scope. As many checks run
 * at once as the machine has cores, and the others wait their turn.
 * @param {{ assets: string, command: string, scope: string }} input
 * @returns {Promise<{ status: number | string | null, stdout: string, stderr: string }>}
 */
export function runCommand({ assets, command, scope }) {
  const argv = command.split(' ').map((part) => part.replaceAll('{assets}', assets).replaceAll('{scope}', scope));

  return new Promise((resolve) => {
    const start = () => {
      running += 1;
      execFile(argv[0], argv.slice(1), { cwd: scope, encoding: 'utf-8', maxBuffer: MAX_OUTPUT_BYTES }, (error, stdout, stderr) => {
        running -= 1;
        waiting.shift()?.();
        resolve({ status: error === null ? 0 : error.code, stdout, stderr });
      });
    };

    if (running < availableParallelism()) {
      start();
    } else {
      waiting.push(start);
    }
  });
}
