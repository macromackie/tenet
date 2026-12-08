import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, posix } from 'node:path';
import { Effect, Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { Clause, Contract, Isolated, RunIsolated } from '../../protocol/index.mts';
import { checkShadowPiece } from './check-shadow-piece.mts';
import { compareRows } from './compare-rows.mts';
import { HARNESS_ARGV, HARNESS_FILE, LINE_PREFIX, MAX_GENERATOR_INPUTS, MIN_CLEAN_VERSIONS } from './constants.mts';
import type { ShadowComparison, ShadowExtension, ShadowPiece, ShadowVersion } from './types.mts';

/**
 * Input of `compareShadows`. `seed` feeds every input generator, so equal inputs give equal runs. `clause` is the
 * clause the shadow candidates are reported against, because a disagreement names no clause of its own.
 */
type CompareShadowsInput = {
  readonly clause: Clause;
  readonly contract: Contract;
  readonly piece: ShadowPiece;
  readonly root: string;
  readonly runIsolated: RunIsolated;
  readonly seed?: number;
  readonly versions: readonly ShadowVersion[];
};

type WriteScratchInput = {
  readonly extension: ShadowExtension;
  readonly piece: ShadowPiece;
  readonly seed: number;
  readonly versions: readonly ShadowVersion[];
};

type ScratchFile = { readonly name: string; readonly text: string };
type BuildConfigInput = Omit<WriteScratchInput, 'versions'> & { readonly numbers: readonly string[] };
type RunHarnessInput = { readonly directory: string; readonly piece: ShadowPiece; readonly root: string; readonly runIsolated: RunIsolated };
type RunComparisonInput = Omit<CompareShadowsInput, 'clause' | 'contract' | 'seed'> & { readonly extension: ShadowExtension; readonly seed: number };

const SHADOW_DIRECTORY = '.tenet-shadow';
const CONFIG_FILE = 'config.json';
const DEFAULT_SEED = 1;
const HARNESS_WALL_MS = 120_000;
const HARNESS_OUTPUT_BYTES = 8_388_608;
const TEMP_DIRECTORY = tmpdir();
const SCRATCH_PREFIX = join(TEMP_DIRECTORY, 'tenet-shadow-');

const HARNESS_SOURCE = String.raw`import { readFileSync } from 'node:fs';

const config = JSON.parse(readFileSync(new URL('./config.json', import.meta.url), 'utf8'));
const prefix = config.prefix;

function encode(value) {
  if (value === undefined) return { $undefined: true };
  if (typeof value === 'number' && !Number.isFinite(value)) return { $number: String(value) };
  if (typeof value === 'bigint') return { $bigint: String(value) };
  if (typeof value === 'function' || typeof value === 'symbol') return { ['$' + typeof value]: true };
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(encode);
  if (value instanceof Map) return { $map: [...value].map(encode) };
  if (value instanceof Set) return { $set: [...value].map(encode) };
  if (value instanceof Date) return { $date: Number.isNaN(value.getTime()) ? 'invalid' : value.toISOString() };
  const out = {};
  for (const key of Object.keys(value).sort()) out[key] = encode(value[key]);
  return out;
}

async function load(specifier) {
  try {
    return { module: await import(new URL(specifier, import.meta.url).href), ok: true };
  } catch (error) {
    return { error: String(error), ok: false };
  }
}

async function call(loaded, args) {
  if (!loaded.ok) return null;
  try {
    const value = await loaded.module[config.entry](...structuredClone(args));
    return JSON.stringify(encode(value));
  } catch (error) {
    return JSON.stringify({ $threw: error instanceof Error ? error.name : typeof error });
  }
}

async function readInputs() {
  const seen = new Map();
  for (const specifier of config.generators) {
    const loaded = await load(specifier);
    if (!loaded.ok || typeof loaded.module.default !== 'function') continue;
    let list;
    try {
      list = await loaded.module.default(config.seed);
    } catch {
      continue;
    }
    if (!Array.isArray(list)) continue;
    for (const item of list.slice(0, config.maxInputs)) {
      const args = Array.isArray(item) ? item : [item];
      seen.set(JSON.stringify(args), args);
    }
  }
  return [...seen.values()];
}

const original = await load(config.original);
const versions = [];
for (const specifier of config.versions) versions.push(await load(specifier));
const inputs = await readInputs();
if (original.ok) {
  for (const args of inputs) {
    const outputs = [await call(original, args)];
    for (const version of versions) outputs.push(await call(version, args));
    console.log(prefix + JSON.stringify({ input: JSON.stringify(args), outputs }));
  }
}
console.log(prefix + JSON.stringify({ done: true, inputs: inputs.length, loaded: versions.map((version) => version.ok), original: original.ok ? null : original.error }));
`;

/** The harness configuration: the entry, the seed, and module paths relative to the harness. */
function buildConfig({ extension, numbers, piece, seed }: BuildConfigInput): string {
  const generators = numbers.map((number) => `./inputs-${number}.mjs`);
  const versions = numbers.map((number) => `./version-${number}${extension}`);
  const config = { entry: piece.entry, generators, maxInputs: MAX_GENERATOR_INPUTS, original: `../${basename(piece.path)}`, prefix: LINE_PREFIX, seed, versions };

  return JSON.stringify(config);
}

/**
 * Writes the clean versions, their input generators, the harness and its configuration into a new scratch folder on
 * the host, and returns the folder. The sandbox later places it next to the piece in a view of the project.
 */
async function writeScratch({ versions, ...rest }: WriteScratchInput): Promise<string> {
  const directory = await mkdtemp(SCRATCH_PREFIX);
  const numbered = [...versions.entries()];

  const modules = numbered.flatMap(([index, version]): readonly ScratchFile[] => [
    { name: `version-${String(index + 1)}${rest.extension}`, text: version.code },
    { name: `inputs-${String(index + 1)}.mjs`, text: version.inputs },
  ]);

  const numbers = numbered.map(([index]) => String(index + 1));
  const config = buildConfig({ ...rest, numbers });
  const files = [...modules, { name: HARNESS_FILE, text: HARNESS_SOURCE }, { name: CONFIG_FILE, text: config }];

  for (const { name, text } of files) {
    const file = join(directory, name);

    // oxlint-disable-next-line no-await-in-loop -- A handful of small files, written in order.
    await writeFile(file, text);
  }

  return directory;
}

/**
 * Runs the harness in the sandbox. The scratch folder becomes a folder beside the piece in the view, so the harness
 * imports the original from its place in the project and the project itself is never written.
 */
async function runHarness({ directory, piece, root, runIsolated }: RunHarnessInput): Promise<Isolated> {
  const parent = posix.dirname(piece.path);
  const scope = posix.join(parent, SHADOW_DIRECTORY);
  const limits = { outputBytes: HARNESS_OUTPUT_BYTES, wallMs: HARNESS_WALL_MS };
  const run = Effect.promise(async () => await runIsolated({ argv: HARNESS_ARGV, cwd: scope, limits, root, scope, tree: directory }));
  const cleanup = Effect.promise(async () => await rm(directory, { force: true, recursive: true }));
  const cleaned = Effect.ensuring(run, cleanup);

  return await Effect.runPromise(cleaned);
}

/** Writes the scratch folder and runs the harness. Any throw on the way becomes a reason. */
async function runComparison({ extension, piece, root, runIsolated, seed, versions }: RunComparisonInput): Promise<Result.Result<Isolated, string>> {
  async function runAll(): Promise<Isolated> {
    const directory = await writeScratch({ extension, piece, seed, versions });

    return await runHarness({ directory, piece, root, runIsolated });
  }

  const ran = await settle({ run: runAll });

  return Result.mapError(ran, (error) => error.message);
}

/**
 * Runs the clean versions against the original in the sandbox on the inputs they generated, and returns the inputs
 * where the clean versions agree and the original differs as `shadow` candidates. A harness that crashes or times out
 * yields no candidates and a reason. It never throws.
 */
export async function compareShadows({ clause, contract, piece, root, runIsolated, seed = DEFAULT_SEED, versions }: CompareShadowsInput): Promise<ShadowComparison> {
  const checked = checkShadowPiece({ piece });

  if (Result.isFailure(checked)) {
    return checked.failure;
  }

  if (versions.length < MIN_CLEAN_VERSIONS) {
    return { kind: 'failed', reason: `${String(versions.length)} clean versions were written, and at least ${String(MIN_CLEAN_VERSIONS)} are needed` };
  }

  const isolated = await runComparison({ extension: checked.success, piece, root, runIsolated, seed, versions });

  if (Result.isFailure(isolated)) {
    return { kind: 'failed', reason: isolated.failure };
  }

  return compareRows({ clause, contract, isolated: isolated.success, piece });
}
