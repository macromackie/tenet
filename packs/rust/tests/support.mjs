/**
 * What the pack's tests share: the contracts and their clauses, and a copy of each finished
 * contract laid out as sync writes it, with the pack's `lib/` in `assets/checks/lib/`.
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

/** Every contract folder of the pack, by name. */
export const NAMES = readdirSync(CONTRACTS).filter((name) => statSync(path.join(CONTRACTS, name)).isDirectory()).toSorted();

/** The contracts that ship cases. A contract with an `assets/cases` folder is finished. */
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
 * The clauses of a contract: sentence, id, source line and the check command in their prose.
 * @param {string} name
 */
export function readClauses(name) {
  const text = readFileSync(path.join(CONTRACTS, name, 'CONTRACT.md'), 'utf-8');
  const sections = text.split(/^## /mu).slice(1);
  return sections.map((section) => {
    const sentence = section.slice(0, section.indexOf('\n'));
    const command = CHECK_LINE.exec(section)?.groups?.command;
    return { command, id: slug(sentence), sentence, source: section.split('\n')[2] };
  });
}

/**
 * Copy a contract's assets into a temp folder as sync lays them out, and return that folder
 * with a function that removes it.
 * @param {string} name
 */
export function syncContract(name) {
  const root = mkdtempSync(path.join(tmpdir(), `${name}-`));
  const assets = path.join(root, 'assets');
  cpSync(path.join(CONTRACTS, name, 'assets'), assets, { recursive: true });
  if (existsSync(path.join(assets, 'checks'))) {
    cpSync(LIB, path.join(assets, 'checks/lib'), { recursive: true });
  }
  return { assets, remove: () => rmSync(root, { force: true, recursive: true }) };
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
