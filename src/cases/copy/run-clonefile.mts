import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { platform } from 'node:process';
import { Effect, Option, Result } from 'effect';
import { settle } from '../settle.mts';

/** How many `osascript` workers invoke APFS `clonefile(2)` in parallel under Node. */
const CLONE_CONCURRENCY = 8;

/** `CLONE_NOFOLLOW` from `<sys/clonefile.h>`: clone symbolic links themselves without following them. */
const CLONE_NOFOLLOW = 1;

/** Built-in macOS JXA runner used to invoke `clonefile(2)` when running under Node. */
const OSASCRIPT_BINARY = '/usr/bin/osascript';
const OSASCRIPT_ARGUMENTS = ['-l', 'JavaScript', '-'] as const satisfies readonly string[];

/** System library on macOS exporting `clonefile(2)`. */
const LIBSYSTEM_DYLIB = 'libSystem.B.dylib';

/** Computed so `esbuild` leaves the Bun built-in external during Node bundling. */
const BUN_FFI_SPECIFIER = ['bun', 'ffi'].join(':');

const ENCODER = new TextEncoder();

/** Whether APFS cloning completed or the caller should fall back to per-file copying. */
export type CloneOutcome = 'cloned' | 'fallback';

/** One source-to-target entry cloned via `clonefile(2)`. */
export type ClonePair = Readonly<{ isDirectory: boolean; source: string; target: string }>;

type BucketPairsInput = Readonly<{ pairs: readonly ClonePair[]; workerCount: number }>;

type WriteScriptInput = Readonly<{ child: ReturnType<typeof execFile>; script: string }>;

type WriteOutcome = 'unavailable' | 'written';

type InvokeClonefileInput = Readonly<{ flags: number; source: Uint8Array; target: Uint8Array }>;

type NativeClonefile = Readonly<{ run: (input: InvokeClonefileInput) => CloneOutcome }>;

const NATIVE_CLONEFILE_KEY = 'clonefile';

type ReadPropertyInput = Readonly<{ key: string; value: unknown }>;

function readObjectProperty({ key, value }: ReadPropertyInput): Option.Option<unknown> {
  if (typeof value !== 'object' || value === null) {
    return Option.none();
  }

  const found: unknown = Reflect.get(value, key);

  return Option.fromUndefinedOr(found);
}

function isBunMacos(): boolean {
  return platform === 'darwin' && Object.hasOwn(globalThis, 'Bun');
}

function readClonefileDescriptor(imported: unknown): Option.Option<Readonly<Record<string, unknown>>> {
  const ffiType = readObjectProperty({ key: 'FFIType', value: imported });

  if (Option.isNone(ffiType)) {
    return Option.none();
  }

  const cstring = readObjectProperty({ key: 'cstring', value: ffiType.value });
  const u32 = readObjectProperty({ key: 'u32', value: ffiType.value });
  const i32 = readObjectProperty({ key: 'i32', value: ffiType.value });

  if (Option.isNone(cstring) || Option.isNone(u32) || Option.isNone(i32)) {
    return Option.none();
  }

  return Option.some({ clonefile: { args: [cstring.value, cstring.value, u32.value], returns: i32.value } });
}

function readClonefileSymbol(library: unknown): Option.Option<NativeClonefile> {
  const symbols = readObjectProperty({ key: 'symbols', value: library });

  if (Option.isNone(symbols)) {
    return Option.none();
  }

  const clonefileSymbol = readObjectProperty({ key: 'clonefile', value: symbols.value });

  if (Option.isNone(clonefileSymbol) || typeof clonefileSymbol.value !== 'function') {
    return Option.none();
  }

  const nativeCall = clonefileSymbol.value;

  function runNativeCall({ flags, source, target }: InvokeClonefileInput): CloneOutcome {
    const status: unknown = Reflect.apply(nativeCall, undefined, [source, target, flags]);

    if (status === 0) {
      return 'cloned';
    }

    return 'fallback';
  }

  return Option.some({ run: runNativeCall });
}

function bindNativeClonefile(imported: unknown): Option.Option<NativeClonefile> {
  const openLibrary = readObjectProperty({ key: 'dlopen', value: imported });
  const descriptor = readClonefileDescriptor(imported);

  if (Option.isNone(openLibrary) || typeof openLibrary.value !== 'function' || Option.isNone(descriptor)) {
    return Option.none();
  }

  const library: unknown = Reflect.apply(openLibrary.value, undefined, [LIBSYSTEM_DYLIB, descriptor.value]);

  return readClonefileSymbol(library);
}

async function openNativeClonefile(): Promise<Option.Option<NativeClonefile>> {
  async function readSymbol(): Promise<Option.Option<NativeClonefile>> {
    const imported: unknown = await import(BUN_FFI_SPECIFIER);

    return bindNativeClonefile(imported);
  }

  const loaded = await settle({ run: readSymbol });

  return Result.getOrElse(loaded, () => Option.none());
}

function createNativeClonefileReader(): () => Promise<Option.Option<NativeClonefile>> {
  const pendingLoaders = new Map<string, Promise<Option.Option<NativeClonefile>>>();

  return async function readCachedNativeClonefile(): Promise<Option.Option<NativeClonefile>> {
    const existing = pendingLoaders.get(NATIVE_CLONEFILE_KEY);

    if (existing !== undefined) {
      return await existing;
    }

    const loading = openNativeClonefile();

    pendingLoaders.set(NATIVE_CLONEFILE_KEY, loading);

    return await loading;
  };
}

const readNativeClonefile = createNativeClonefileReader();

function encodeNullTerminated(value: string): Uint8Array {
  return ENCODER.encode(`${value}\0`);
}

type RunNativeCloneInput = Readonly<{ clonefile: NativeClonefile; pairs: readonly ClonePair[] }>;

function runNativeClonePairs({ clonefile, pairs }: RunNativeCloneInput): CloneOutcome {
  for (const pair of pairs) {
    const source = encodeNullTerminated(pair.source);
    const target = encodeNullTerminated(pair.target);

    if (clonefile.run({ flags: CLONE_NOFOLLOW, source, target }) !== 'cloned') {
      return 'fallback';
    }
  }

  return 'cloned';
}

function buildCloneScript(pairs: readonly ClonePair[]): string {
  const rows = pairs.map((pair) => [pair.source, pair.target]);
  const serialized = JSON.stringify(rows);

  return [
    'ObjC.bindFunction("clonefile", ["int", ["string", "string", "unsigned int"]]);',
    `const pairs = ${serialized};`,
    `for (const [from, to] of pairs) { if ($.clonefile(from, to, ${String(CLONE_NOFOLLOW)}) !== 0) { throw new Error(from); } }`,
    '0;',
  ].join('\n');
}

async function waitForExitCode(child: ReturnType<typeof execFile>): Promise<unknown> {
  const values: readonly unknown[] = await once(child, 'exit');

  return values.at(0);
}

function readOutcome(outcome: Result.Result<unknown, Error>): CloneOutcome {
  if (Result.isSuccess(outcome) && outcome.success === 0) {
    return 'cloned';
  }

  return 'fallback';
}

function writeScript({ child, script }: WriteScriptInput): WriteOutcome {
  const stdin = Option.fromNullishOr(child.stdin);

  if (Option.isNone(stdin)) {
    return 'unavailable';
  }

  stdin.value.on('error', () => {
    // Stdin write errors surface as a child spawn error or non-zero exit code.
  });
  stdin.value.end(script);

  return 'written';
}

async function runCloneBatch(pairs: readonly ClonePair[]): Promise<CloneOutcome> {
  const script = buildCloneScript(pairs);
  const child = execFile(OSASCRIPT_BINARY, OSASCRIPT_ARGUMENTS);

  async function readExitCode(): Promise<unknown> {
    return await waitForExitCode(child);
  }

  const exiting = settle({ run: readExitCode });

  if (writeScript({ child, script }) === 'unavailable') {
    return 'fallback';
  }

  const outcome = await exiting;

  return readOutcome(outcome);
}

/** Spread directory pairs evenly across worker buckets first so heavy subtrees clone in parallel. */
function splitIntoBuckets({ pairs, workerCount }: BucketPairsInput): readonly (readonly ClonePair[])[] {
  const buckets: ClonePair[][] = Array.from({ length: workerCount }, () => []);
  const directories = pairs.filter((pair) => pair.isDirectory);
  const leaves = pairs.filter((pair) => !pair.isDirectory);
  const ordered = [...directories, ...leaves];

  for (const [index, pair] of ordered.entries()) {
    const bucket = buckets.at(index % workerCount);

    bucket?.push(pair);
  }

  return buckets.filter((bucket) => bucket.length > 0);
}

function selectWorkerCount(pairs: readonly ClonePair[]): number {
  const directoryCount = pairs.filter((pair) => pair.isDirectory).length;
  const minimumWorkers = Math.max(1, directoryCount);

  return Math.min(CLONE_CONCURRENCY, minimumWorkers);
}

async function runOsascriptClonePairs(pairs: readonly ClonePair[]): Promise<CloneOutcome> {
  const workerCount = selectWorkerCount(pairs);
  const buckets = splitIntoBuckets({ pairs, workerCount });

  const running = Effect.forEach(buckets, (batch) => Effect.promise(async () => await runCloneBatch(batch)), {
    concurrency: CLONE_CONCURRENCY,
  });

  const outcomes = await Effect.runPromise(running);

  if (outcomes.every((outcome) => outcome === 'cloned')) {
    return 'cloned';
  }

  return 'fallback';
}

/** Clone all given source-to-target pairs via macOS APFS `clonefile(2)`. */
export async function runClonePairs(pairs: readonly ClonePair[]): Promise<CloneOutcome> {
  if (pairs.length === 0) {
    return 'cloned';
  }

  if (isBunMacos()) {
    const clonefile = await readNativeClonefile();

    if (Option.isSome(clonefile)) {
      return runNativeClonePairs({ clonefile: clonefile.value, pairs });
    }
  }

  return await runOsascriptClonePairs(pairs);
}
