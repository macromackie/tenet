/** Stamping and writing a pack contract's `CONTRACT.md` with `pack: <name>@<version>`. */
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Effect, Option } from 'effect';
import { buildSyncError } from '../build-sync-error.mts';
import { CONTRACT_FILE, MAX_NAME_LENGTH, NAME_PATTERN, NOT_FOUND } from '../constants.mts';
import { parseDocument } from '../parse/index.mts';
import type { PackSyncError } from '../types.mts';
import { addPackKey } from './add-pack-key.mts';
import { writeFileEffect } from './write-file-effect.mts';

const PACK_VERSION = /^[a-zA-Z0-9.]+$/v;

/** Input of `writePackDocument`. */
type WritePackDocumentInput = {
  readonly directory: string;
  readonly document: string;
  readonly packRef: string;
  readonly root: string;
};

type PackRefInput = { readonly value: string };
type StampCheckInput = { readonly document: string; readonly packRef: string; readonly shown: string };
type VerifyStampedInput = { readonly packRef: string; readonly shown: string; readonly text: string };

/** Tell whether `value` has the `<name>@<version>` shape. */
function isPackRef({ value }: PackRefInput): boolean {
  const at = value.indexOf('@');

  if (at === NOT_FOUND) {
    return false;
  }

  const name = value.slice(0, at);
  const version = value.slice(at + 1);
  const isValidName = name.length <= MAX_NAME_LENGTH && NAME_PATTERN.test(name);

  return isValidName && PACK_VERSION.test(version);
}

/** Verify the stamped text parses back with `pack: <packRef>`. */
function verifyStamped({ packRef, shown, text }: VerifyStampedInput): Effect.Effect<string, PackSyncError> {
  const after = parseDocument({ path: shown, text });

  if (Option.isNone(after.pack) || after.pack.value !== packRef) {
    const message = "the `pack` key does not fit in the document's frontmatter";
    const error = buildSyncError({ problem: { message, path: shown } });

    return Effect.fail(error);
  }

  return Effect.succeed(text);
}

/** Validate `document` and return its text stamped with `pack: <packRef>`. */
function buildStampedText({ document, packRef, shown }: StampCheckInput): Effect.Effect<string, PackSyncError> {
  if (!isPackRef({ value: packRef })) {
    const message = `the pack ${JSON.stringify(packRef)} is not written \`<pack>@<version>\``;
    const error = buildSyncError({ problem: { message, path: shown } });

    return Effect.fail(error);
  }

  const before = parseDocument({ path: shown, text: document });

  if (Option.isSome(before.pack)) {
    const error = buildSyncError({ problem: { message: 'the shipped document already names a pack', path: shown } });

    return Effect.fail(error);
  }

  const text = addPackKey({ document, pack: packRef });

  return verifyStamped({ packRef, shown, text });
}

/** Map a missing file read error to `Option.none()`. */
function readMissingDocument(): Option.Option<never> {
  return Option.none();
}

/** Read existing UTF-8 text at `disk`, returning `Option.none()` when absent. */
function readExistingDocument(disk: string): Effect.Effect<Option.Option<string>> {
  async function tryRead(): Promise<string> {
    return await readFile(disk, 'utf-8');
  }

  const attempt = Effect.tryPromise({ catch: readMissingDocument, try: tryRead });

  return Effect.option(attempt);
}

/** Stamp `pack: <packRef>` into `document` and write `CONTRACT.md` when its contents changed. */
export function writePackDocument({
  directory,
  document,
  packRef,
  root,
}: WritePackDocumentInput): Effect.Effect<{ readonly hasChanged: boolean; readonly text: string }, PackSyncError> {
  return Effect.gen(function* () {
    const shown = `${directory}/${CONTRACT_FILE}`;
    const text = yield* buildStampedText({ document, packRef, shown });
    const disk = resolve(root, directory, CONTRACT_FILE);
    const existing = yield* readExistingDocument(disk);

    if (Option.isSome(existing) && existing.value === text) {
      return { hasChanged: false, text };
    }

    yield* writeFileEffect({ content: text, disk, shown });

    return { hasChanged: true, text };
  });
}
