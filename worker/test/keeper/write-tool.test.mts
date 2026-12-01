/** Tests of the keeper's `write` tool: what it may write for a pack contract, and the rules of `notes.md`. */

import { strict as assert } from 'node:assert';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { hashBytes } from '../../cases/index.mts';
import { CheckClaims, createWriteTool } from '../../keeper/index.mts';
import type { Contract, Event } from '../../protocol/index.mts';
import { buildContract } from './support/index.mts';

type WriteInput = { readonly content: string; readonly context: TestContext; readonly contract: Contract; readonly path: string };

/** Input of `checkPackChecksRefused`, one check of the suite. */
type CheckPackChecksRefusedInput = { readonly context: TestContext };

type Written = { readonly error: string; readonly events: readonly Event[]; readonly file: string };

const BASE = buildContract({ name: 'refunds' });
const TEMP = tmpdir();
const PREFIX = join(TEMP, 'tenet-write-');
const SCOPE_NOTES = '## Scope\n\nsrc/legacy is exempt.\n\n## Learned\n\nold.\n';

/** The message of what a tool call threw. */
function readMessage(error: unknown): string {
  if (error instanceof Error) {
    return error.message;
  }

  return 'not an error';
}

/** A failed call's message, as `write` returns it. */
function keepMessage(message: string): string {
  return message;
}

/** The error of a call that wrote: none. */
function returnNoError(): string {
  return '';
}

/** Calls the tool once in a fresh project, and returns its error, empty when it wrote, its events and the file it names. */
async function write({ content, context, contract, path }: WriteInput): Promise<Written> {
  const root = await mkdtemp(PREFIX);
  const events: Event[] = [];

  context.after(async () => await rm(root, { force: true, recursive: true }));

  function emit(event: Event): void {
    events.push(event);
  }

  const claims = new CheckClaims();
  const tool = createWriteTool({ claims, contract, emit, owner: 'sharpen', root });

  async function execute(): Promise<unknown> {
    return await tool.execute({ arguments: { content, path } });
  }

  const failing = Effect.tryPromise({ catch: readMessage, try: execute }).pipe(Effect.match({ onFailure: keepMessage, onSuccess: returnNoError }));
  const error = await Effect.runPromise(failing);

  return { error, events, file: join(root, contract.dir, 'assets', path) };
}

/** A synced pack contract whose document is the one its receipt records. */
function buildPackContract(): Contract {
  const bytes = Buffer.from(BASE.document, 'utf-8');
  const pack = { document: hashBytes({ bytes }), name: 'typescript', version: '1' };

  return { ...BASE, pack: 'typescript@1', receipt: { clauses: {}, contract: 'refunds', pack, schema: 'tenet.receipt/1' } };
}

/** Clause: keepers/a-keeper-writes-only-under-assets-checks-and-assets-notes-md-of (sync owns a pack contract's checks). */
async function checkPackChecksRefused({ context }: CheckPackChecksRefusedInput): Promise<void> {
  const synced = buildPackContract();
  const refused = await write({ content: 'exit 0\n', context, contract: synced, path: 'checks/a.sh' });
  const edited = await write({ content: 'exit 0\n', context, contract: { ...synced, document: `${BASE.document}edited\n` }, path: 'checks/a.sh' });
  const notes = await write({ content: '## Learned\n\nnew.\n', context, contract: synced, path: 'notes.md' });

  const editedText = await readFile(edited.file, 'utf-8');
  const notesText = await readFile(notes.file, 'utf-8');

  assert.match(refused.error, /only a sync replaces them/v);
  assert.deepEqual(refused.events, []);
  assert.deepEqual([edited.error, editedText, notes.error, notesText], ['', 'exit 0\n', '', '## Learned\n\nnew.\n']);
}

/** Input of `checkNotesSections`: one check of the suite, as for `checkPackChecksRefused`. */
type CheckNotesSectionsInput = CheckPackChecksRefusedInput;

/** Clause: keepers/what-a-keeper-should-remember-goes-into-notes-md-which-is (three sections, and only Learned rewritten). */
async function checkNotesSections({ context }: CheckNotesSectionsInput): Promise<void> {
  const contract = { ...BASE, notes: SCOPE_NOTES };
  const unknown = await write({ content: '## Probe results\n\nholds\n', context, contract, path: 'notes.md' });
  const scope = await write({ content: '## Scope\n\nnothing.\n\n## Learned\n\nnew.\n', context, contract, path: 'notes.md' });
  const kept = await write({ content: '## Scope\n\nsrc/legacy is exempt.\n\n## Learned\n\nnew.\n', context, contract, path: 'notes.md' });

  const keptText = await readFile(kept.file, 'utf-8');

  assert.match(unknown.error, /only the sections ## Scope, ## Answers and ## Learned/v);
  assert.match(scope.error, /you may rewrite only ## Learned/v);
  assert.deepEqual([kept.error, keptText], ['', '## Scope\n\nsrc/legacy is exempt.\n\n## Learned\n\nnew.\n']);
}

void describe('the keeper write tool', () => {
  void it('never writes checks of a pack contract that sync owns', async (context) => await checkPackChecksRefused({ context }));
  void it('keeps notes.md to its sections and rewrites only Learned', async (context) => await checkNotesSections({ context }));
});
