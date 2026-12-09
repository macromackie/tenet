/**
 * What the pack's tests share: the contracts on disk, their clauses, and a synced copy of each
 * finished contract's assets with the pack's `lib/` in `assets/checks/lib/`, as sync lays it out.
 * A contract is finished when it has an `assets/cases` folder.
 */
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after } from 'node:test';
import { fileURLToPath } from 'node:url';
import { closeWorkers, runCommand } from '../../worker-pool.mjs';

after(closeWorkers);

export { runCommand };

export const PACK = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
export const CONTRACTS = path.join(PACK, 'contracts');
const LIB = path.join(PACK, 'lib');
const CHECK_LINE = /^Check: `(?<command>[^`]+)`$/mu;
const MAX_ID = 64;

/**
 * The slug of a clause sentence, as the contract format defines the clause id.
 * @param {string} sentence
 * @returns {string}
 */
export function slug(sentence) {
  const dashed = sentence.toLowerCase().replaceAll(/[^a-z0-9]+/gu, '-').replaceAll(/^-+|-+$/gu, '');

  if (dashed.length <= MAX_ID) {
    return dashed;
  }

  const cut = dashed.slice(0, MAX_ID + 1);

  return cut[MAX_ID] === '-' ? dashed.slice(0, MAX_ID) : cut.slice(0, cut.lastIndexOf('-'));
}

/**
 * The clauses of a contract: sentence, id, source line and the check command in their prose.
 * @param {string} name
 */
export function readClauses(name) {
  const text = readFileSync(path.join(CONTRACTS, name, 'CONTRACT.md'), 'utf-8');

  return text.split(/^## /mu).slice(1).map((section) => {
    const sentence = section.slice(0, section.indexOf('\n'));
    const command = CHECK_LINE.exec(section)?.groups?.command;

    return { command, id: slug(sentence), sentence, source: section.split('\n')[2] };
  });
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
 * Every file under a folder, relative to it with `/` separators, links included.
 * @param {string} folder
 * @returns {string[]}
 */
export function listTree(folder) {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => !entry.isDirectory())
    .map((entry) => path.relative(folder, path.join(entry.parentPath, entry.name)).split(path.sep).join('/'))
    .toSorted();
}

export const names = readdirSync(CONTRACTS).filter((name) => statSync(path.join(CONTRACTS, name)).isDirectory());
export const finished = names.filter((name) => existsSync(path.join(CONTRACTS, name, 'assets/cases')));
export const unfinished = names.filter((name) => !finished.includes(name));

/**
 * Copy each finished contract's assets into a temporary folder with the pack's lib, and return
 * the folder of the copies. The copies are removed when the test file ends.
 * @returns {string}
 */
export function syncFinished() {
  const synced = mkdtempSync(path.join(tmpdir(), 'typescript-pack-'));

  after(() => {
    closeWorkers();
    rmSync(synced, { force: true, recursive: true });
  });

  for (const name of finished) {
    const assets = path.join(synced, name, 'assets');

    cpSync(path.join(CONTRACTS, name, 'assets'), assets, { recursive: true });
    cpSync(LIB, path.join(assets, 'checks/lib'), { recursive: true });
  }

  return synced;
}
