/** A disposable project with one contract whose receipt lists real check scripts with their real hashes. */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import type { TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import { hashBytes, hashCases, readAssetHashes, readContractPath } from '../../../cases/index.mts';
import type { CheckEntry, Clause, Contract, ExamResult, ReceiptEntry, Source } from '../../../protocol/index.mts';
import { buildCases } from './build-cases.mts';

/** Files, checks and clauses are written one after another. */
const WRITE_CONCURRENCY = 1;

/** One check script, written under `assets/checks/`. */
export type CheckSpec = { readonly body: string; readonly name: string };

/** One clause of the test contract. With `hasExam: false` it has no receipt entry. `results` are its exam's answers. */
export type ClauseSpec = {
  readonly checks?: readonly CheckSpec[];
  readonly hasExam?: boolean;
  readonly id: string;
  readonly results?: readonly ExamResult[];
  readonly settledBy?: ReceiptEntry['settled_by'];
  readonly source?: Source;
};

/** Input of `buildProject`. `files` are project files by path. */
export type BuildProjectInput = {
  readonly clauses: readonly ClauseSpec[];
  readonly context: TestContext;
  readonly files: Readonly<Record<string, string>>;
  readonly name?: string;
  /** An existing project to add the contract to. A new temp folder by default. */
  readonly root?: string;
  /** With a state directory, the contract is a private one under its `private/` folder. In the tree by default. */
  readonly stateDirectory?: string;
};

/** The project and its parsed contract. */
export type BuiltProject = { readonly contract: Contract; readonly root: string };

/** Input of `writeText`. */
type WriteTextInput = { readonly path: string; readonly text: string };

/** Input of `writeCheck`. */
type WriteCheckInput = { readonly assets: string; readonly check: CheckSpec };

/** Input of `writeClause`. */
type WriteClauseInput = { readonly assets: string; readonly spec: ClauseSpec };

/** A clause id, its receipt entry without check files, and the runs of its checks. */
type Written = { readonly entry: Omit<ReceiptEntry, 'checks'>; readonly runs: readonly CheckEntry['run'][]; readonly spec: ClauseSpec };

/** Writes one file, creating its folder. */
async function writeText({ path, text }: WriteTextInput): Promise<void> {
  const folder = dirname(path);

  await mkdir(folder, { recursive: true });
  await writeFile(path, text);
}

/** Writes one check script and returns its run, which `files` joins once every check is written. */
async function writeCheck({ assets, check }: WriteCheckInput): Promise<CheckEntry['run']> {
  const path = `checks/${check.name}`;
  const file = join(assets, path);

  await writeText({ path: file, text: check.body });

  return ['/bin/sh', `{assets}/${path}`];
}

/** Input of `writeCasesFile`. */
type WriteCasesFileInput = { readonly assets: string; readonly id: string };

/** Writes the clause's cases file and returns the hash of its cases. */
async function writeCasesFile({ assets, id }: WriteCasesFileInput): Promise<string> {
  const path = join(assets, 'cases', `${id}.json`);
  const casesFile = buildCases({ clause: id });
  const text = `${JSON.stringify(casesFile)}\n`;

  await writeText({ path, text });

  const hash = await hashCases({ assets, clause: id });

  return Option.getOrThrow(hash);
}

/** Writes a clause's checks and cases, and builds its receipt entry from their hashes. */
async function writeClause({ assets, spec }: WriteClauseInput): Promise<Written> {
  const { checks: specs = [], results = [], settledBy = 'script' } = spec;
  const writing = Effect.forEach(specs, (check) => Effect.promise(async () => await writeCheck({ assets, check })), { concurrency: WRITE_CONCURRENCY });
  const runs = await Effect.runPromise(writing);
  const cases = await writeCasesFile({ assets, id: spec.id });
  const exam = { cases, examiner: 'examiner-model', keeper: 'keeper-model', passed: settledBy !== 'none', results };
  const bytes = Buffer.from(`${spec.id}.`);

  return { entry: { exam, sentence: hashBytes({ bytes }), settled_by: settledBy }, runs, spec };
}

/** Input of `buildContract`. */
type BuildContractInput = {
  readonly assets: string;
  readonly directory: string;
  readonly files: Readonly<Record<string, string>>;
  readonly name: string;
  readonly written: readonly Written[];
};

/** The parsed contract, as the CLI would send it. Every check records every file under `assets/checks/`. */
async function buildContract({ assets, directory, files, name, written }: BuildContractInput): Promise<Contract> {
  const hashes = await readAssetHashes({ assets, folders: ['checks'] });
  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps check files as a plain object.
  const checkFiles = Object.fromEntries(hashes);

  const kept = written
    .filter(({ spec }) => spec.hasExam !== false)
    .map(({ entry, runs, spec }) => [spec.id, { ...entry, checks: runs.map((run) => ({ files: checkFiles, run })) }] as const);

  // ast-grep-ignore: object-from-entries-typescript -- The receipt format keeps its clauses as a plain object.
  const entries = Object.fromEntries(kept);

  const clauses = written.map(({ spec }): Clause => {
    const source = spec.source ?? { type: 'stated' };
    const line = written.findIndex((one) => one.spec === spec) + 1;

    return { id: spec.id, line, prose: '', sentence: `${spec.id}.`, source };
  });

  const governed = Object.keys(files).filter((path) => path.startsWith('src/'));
  const receipt = { clauses: entries, contract: name, schema: 'tenet.receipt/1' } as const;

  return { clauses, description: 'A test contract.', dir: directory, document: '', governed, governs: ['src/**'], kind: null, name, notes: null, pack: null, receipt, scope: '', title: 'Money' };
}

/** Input of `openRoot`. */
type OpenRootInput = Pick<BuildProjectInput, 'context' | 'root'>;

/** Input of `readDirectory`. */
type ReadDirectoryInput = Pick<BuildProjectInput, 'stateDirectory'> & { readonly name: string; readonly root: string };

/**
 * The contract's folder as the CLI names it: `.contracts/<name>` in the tree, or private `<state>/private/.contracts/<name>`,
 * relative to the root when the state directory is inside the project and absolute otherwise.
 */
function readDirectory({ name, root, stateDirectory }: ReadDirectoryInput): string {
  if (stateDirectory === undefined) {
    return `.contracts/${name}`;
  }

  const folder = join(stateDirectory, 'private', '.contracts', name);
  const inside = relative(root, folder);

  if (inside.startsWith('..')) {
    return folder;
  }

  return inside;
}

/** The given project folder, or a new temp folder removed when the test ends. */
async function openRoot({ context, root }: OpenRootInput): Promise<string> {
  if (root !== undefined) {
    return root;
  }

  const system = tmpdir();
  const temp = join(system, 'tenet-jobs-');
  const made = await mkdtemp(temp);

  context.after(async () => {
    await rm(made, { force: true, recursive: true });
  });

  return made;
}

/** Input of `writeProjectFile`. `entry` is a path from the root and its text. */
type WriteProjectFileInput = { readonly entry: readonly [string, string]; readonly root: string };

/** Writes one project file. */
async function writeProjectFile({ entry, root }: WriteProjectFileInput): Promise<void> {
  const [path, text] = entry;
  const full = join(root, path);

  await writeText({ path: full, text });
}

/** Creates the project, removed when the test ends. The contract `name` sits at the root and governs `src/**`. */
export async function buildProject({ clauses, context, files, name = 'money', ...place }: BuildProjectInput): Promise<BuiltProject> {
  const root = await openRoot({ context, ...place });
  const directory = readDirectory({ ...place, name, root });
  const assets = readContractPath({ contract: { dir: directory }, path: 'assets', root });
  const entries = Object.entries(files);
  const writingFiles = Effect.forEach(entries, (entry) => Effect.promise(async () => await writeProjectFile({ entry, root })), { concurrency: WRITE_CONCURRENCY });
  const writingClauses = Effect.forEach(clauses, (spec) => Effect.promise(async () => await writeClause({ assets, spec })), { concurrency: WRITE_CONCURRENCY });

  await Effect.runPromise(writingFiles);

  const written = await Effect.runPromise(writingClauses);
  const contract = await buildContract({ assets, directory, files, name, written });

  return { contract, root };
}
