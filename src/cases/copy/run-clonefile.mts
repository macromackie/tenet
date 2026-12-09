/** APFS `clonefile(2)` binding through `bun:ffi` on macOS. */
import { platform } from 'node:process';
import { dlopen, FFIType } from 'bun:ffi';
import { Option, Result } from 'effect';

/** `CLONE_NOFOLLOW` from `<sys/clonefile.h>`: clone symbolic links themselves without following them. */
const CLONE_NOFOLLOW = 1;

/** System library on macOS exporting `clonefile(2)`. */
const LIBSYSTEM_DYLIB = 'libSystem.B.dylib';

const NATIVE_CLONEFILE_KEY = 'clonefile';

const ENCODER = new TextEncoder();

/** Whether APFS cloning completed or the caller should fall back to per-file copying. */
export type CloneOutcome = 'cloned' | 'fallback';

/** One source-to-target entry cloned via `clonefile(2)`. */
export type ClonePair = Readonly<{ isDirectory: boolean; source: string; target: string }>;

type InvokeClonefileInput = Readonly<{ flags: number; source: Uint8Array; target: Uint8Array }>;

type NativeClonefile = Readonly<{ run: (input: InvokeClonefileInput) => CloneOutcome }>;

type RunNativeCloneInput = Readonly<{ clonefile: NativeClonefile; pairs: readonly ClonePair[] }>;

function openNativeClonefile(): Option.Option<NativeClonefile> {
  if (platform !== 'darwin') {
    return Option.none();
  }

  const opened = Result.try(() =>
    dlopen(LIBSYSTEM_DYLIB, {
      clonefile: { args: [FFIType.cstring, FFIType.cstring, FFIType.u32], returns: FFIType.i32 },
    }),
  );

  if (Result.isFailure(opened)) {
    return Option.none();
  }

  const nativeCall = opened.success.symbols.clonefile;

  function runNativeCall({ flags, source, target }: InvokeClonefileInput): CloneOutcome {
    const status = nativeCall(source, target, flags);

    if (status === 0) {
      return 'cloned';
    }

    return 'fallback';
  }

  return Option.some({ run: runNativeCall });
}

function createNativeClonefileReader(): () => Option.Option<NativeClonefile> {
  const cachedReaders = new Map<string, Option.Option<NativeClonefile>>();

  return function readCachedNativeClonefile(): Option.Option<NativeClonefile> {
    const existing = cachedReaders.get(NATIVE_CLONEFILE_KEY);

    if (existing !== undefined) {
      return existing;
    }

    const loaded = openNativeClonefile();

    cachedReaders.set(NATIVE_CLONEFILE_KEY, loaded);

    return loaded;
  };
}

const readNativeClonefile = createNativeClonefileReader();

function encodeNullTerminated(value: string): Uint8Array {
  return ENCODER.encode(`${value}\0`);
}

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

/** Clone all given source-to-target pairs via macOS APFS `clonefile(2)`. */
export function runClonePairs(pairs: readonly ClonePair[]): CloneOutcome {
  if (pairs.length === 0) {
    return 'cloned';
  }

  const clonefile = readNativeClonefile();

  if (Option.isNone(clonefile)) {
    return 'fallback';
  }

  return runNativeClonePairs({ clonefile: clonefile.value, pairs });
}
