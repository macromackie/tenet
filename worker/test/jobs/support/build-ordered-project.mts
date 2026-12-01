/** A test project with several contracts, in request order, whose clauses have no exam yet. */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { TestContext } from 'node:test';
import { Effect } from 'effect';
import { readContractPath } from '../../../cases/index.mts';
import type { Contract } from '../../../protocol/index.mts';
import { buildProject } from './build-project.mts';

/** One contract of the project: its name and how many clauses it has. */
export type ContractSize = { readonly name: string; readonly size: number };

/** Input of `buildOrderedProject`. */
export type BuildOrderedProjectInput = { readonly context: TestContext; readonly sizes: readonly ContractSize[] };

/** The project's root and its contracts, in the order of `sizes`. */
export type OrderedProject = { readonly contracts: readonly Contract[]; readonly root: string };

/** Input of `writeContract`. */
type WriteContractInput = ContractSize;

/** The project's one file, which every contract governs. */
const FILES = { 'src/value.txt': 'ok\n' } as const;

/** The contracts are written one after another. */
const WRITE_CONCURRENCY = 1;

/**
 * Writes each contract into one new project, with clauses `<name>-0`, `<name>-1` and so on, none of them examined and
 * none with cases, so the examiner writes them.
 */
export async function buildOrderedProject({ context, sizes }: BuildOrderedProjectInput): Promise<OrderedProject> {
  const system = tmpdir();
  const prefix = join(system, 'tenet-jobs-');
  const root = await mkdtemp(prefix);

  context.after(async () => {
    await rm(root, { force: true, recursive: true });
  });

  async function writeContract({ name, size }: WriteContractInput): Promise<Contract> {
    const indexes = [...Array.from({ length: size }).keys()];
    const clauses = indexes.map((index) => ({ hasExam: false, id: `${name}-${String(index)}` }));
    const built = await buildProject({ clauses, context, files: FILES, name, root });
    const cases = readContractPath({ contract: built.contract, path: 'assets/cases', root });

    await rm(cases, { force: true, recursive: true });

    return built.contract;
  }

  const writing = Effect.forEach(sizes, (size) => Effect.promise(async () => await writeContract(size)), { concurrency: WRITE_CONCURRENCY });
  const contracts = await Effect.runPromise(writing);

  return { contracts, root };
}
